import { Application, Container, Graphics, Text, TextStyle } from 'pixi.js';
import type { Obstacle, SimParams, SimState } from '../sim/index.js';

export interface RendererHandle {
  readonly app: Application;
  render(state: SimState, params: SimParams, debug: DebugRenderInfo | null): void;
  resize(cssWidth: number, cssHeight: number): void;
  destroy(): void;
}

export interface DebugRenderInfo {
  readonly fps: number;
  readonly visible: boolean;
}

export async function createGameRenderer(
  container: HTMLElement,
): Promise<RendererHandle> {
  const app = new Application();
  const initialW = Math.max(1, container.clientWidth);
  const initialH = Math.max(1, container.clientHeight);

  await app.init({
    width: initialW,
    height: initialH,
    backgroundColor: 0x0b1020,
    antialias: false,
    resolution: Math.min(window.devicePixelRatio || 1, 2),
    autoDensity: true,
  });

  app.canvas.style.display = 'block';
  app.canvas.style.width = '100%';
  app.canvas.style.height = '100%';
  container.appendChild(app.canvas);

  const worldLayer = new Container();
  const debugLayer = new Container();
  debugLayer.visible = false;
  app.stage.addChild(worldLayer);
  app.stage.addChild(debugLayer);

  const backdropGfx = new Graphics();
  const obstaclesGfx = new Graphics();
  const johnGfx = new Graphics();
  const dimOverlayGfx = new Graphics();
  worldLayer.addChild(backdropGfx, obstaclesGfx, johnGfx, dimOverlayGfx);

  const debugGfx = import.meta.env.DEV ? new Graphics() : null;
  const debugText = import.meta.env.DEV
    ? new Text({
        text: '',
        style: new TextStyle({
          fontFamily: 'monospace',
          fontSize: 12,
          fill: 0x6dff9b,
          dropShadow: {
            color: 0x000000,
            alpha: 0.9,
            distance: 1,
          },
        }),
      })
    : null;
  if (debugGfx && debugText) {
    debugText.x = 8;
    debugText.y = 8;
    debugLayer.addChild(debugGfx, debugText);
  }

  let viewW = initialW;
  let viewH = initialH;

  const resize = (cssWidth: number, cssHeight: number) => {
    viewW = Math.max(1, Math.floor(cssWidth));
    viewH = Math.max(1, Math.floor(cssHeight));
    app.renderer.resize(viewW, viewH);
  };

  const render = (state: SimState, activeParams: SimParams, debug: DebugRenderInfo | null) => {
    const ppu = viewW / activeParams.screenWidth;
    const floorH = activeParams.floorHeight;
    const camLeft = state.camera.x - activeParams.screenWidth / 2;

    const toScreenX = (worldX: number) => (worldX - camLeft) * ppu;
    const activeFloorRow = Math.floor(activeParams.visibleFloors / 2);
    const activeFloorY = (activeFloorRow + 1) * floorH * ppu;
    const toScreenY = (worldY: number) => activeFloorY - worldY * ppu;

    drawBackdrop(backdropGfx, dimOverlayGfx, state, activeParams, viewW, viewH, ppu, toScreenX);
    drawObstacles(obstaclesGfx, state.corridor.obstacles, ppu, toScreenX, toScreenY);
    drawJohn(johnGfx, state, activeParams, ppu, toScreenX, toScreenY);

    if (import.meta.env.DEV && debug?.visible && debugGfx && debugText) {
      debugLayer.visible = true;
      drawDebugOverlay(debugGfx, debugText, state, activeParams, debug, ppu, toScreenX, toScreenY);
    } else {
      debugLayer.visible = false;
    }
  };

  const destroy = () => {
    app.destroy(true, { children: true });
  };

  return { app, render, resize, destroy };
}

function drawBackdrop(
  gfx: Graphics,
  dimGfx: Graphics,
  state: SimState,
  params: SimParams,
  viewW: number,
  viewH: number,
  ppu: number,
  toScreenX: (x: number) => number,
) {
  gfx.clear();
  dimGfx.clear();

  const floorH = params.floorHeight;
  const floorPx = floorH * ppu;
  const corridorLeftPx = toScreenX(0);
  const corridorRightPx = toScreenX(state.corridor.width);
  const corridorW = corridorRightPx - corridorLeftPx;

  const activeFloorRow = Math.floor(params.visibleFloors / 2);

  // Draw visible floors with the active floor centered
  for (let row = 0; row < params.visibleFloors; row += 1) {
    const yTop = row * floorPx;
    const isActive = row === activeFloorRow;

    // Back interior wall (night office tone)
    gfx.rect(0, yTop, viewW, floorPx).fill(isActive ? 0x1e263b : 0x151b2b);

    // Subtle interior horizontal wainscot stripe
    gfx.rect(corridorLeftPx, yTop + floorPx * 0.68, corridorW, floorPx * 0.32).fill(
      isActive ? 0x192033 : 0x121826,
    );

    // Night office windows along the corridor
    const windowSpacing = 0.5;
    const winW = 0.24 * ppu;
    const winH = floorPx * 0.42;
    const winY = yTop + floorPx * 0.16;
    for (let wx = 0.22; wx < state.corridor.width - 0.1; wx += windowSpacing) {
      const sx = toScreenX(wx);
      if (sx + winW < 0 || sx > viewW) continue;
      gfx.rect(sx, winY, winW, winH).fill(0x0c1428);
      // Window frame & mullion
      gfx.rect(sx, winY, winW, winH).stroke({ color: 0x2d3852, width: 2 });
      gfx.moveTo(sx + winW / 2, winY).lineTo(sx + winW / 2, winY + winH).stroke({
        color: 0x2d3852,
        width: 1.5,
      });
      // Faint distant city lights
      gfx.rect(sx + winW * 0.15, winY + winH * 0.72, 3, 3).fill(0xf3d47d);
      gfx.rect(sx + winW * 0.65, winY + winH * 0.62, 2, 2).fill(0x7fb4ff);
      gfx.rect(sx + winW * 0.78, winY + winH * 0.8, 3, 2).fill(0xe6f0ff);
    }

    // Ceiling fluorescent strip (active floor brighter)
    for (let lx = 0.35; lx < state.corridor.width; lx += 0.7) {
      const sx = toScreenX(lx);
      const lw = 0.18 * ppu;
      if (sx + lw < 0 || sx > viewW) continue;
      gfx.rect(sx, yTop + 4, lw, 5).fill(isActive ? 0xd9e8ff : 0x5c6f94);
    }

    // Vertical structural pillar lines every 1 screen width for clear spatial reference
    for (let px = 0; px <= state.corridor.width; px += 1) {
      const sx = toScreenX(px);
      if (sx < -20 || sx > viewW + 20) continue;
      gfx.rect(sx - 4, yTop, 8, floorPx).fill(isActive ? 0x2b344d : 0x1b2236);
    }

    // Floor slab
    const slabH = Math.max(8, floorPx * 0.08);
    gfx.rect(0, yTop + floorPx - slabH, viewW, slabH).fill(0x3a435a);
    gfx.rect(0, yTop + floorPx - slabH, viewW, 3).fill(isActive ? 0x7381a3 : 0x45506b);
  }

  // Corridor boundary walls (left and right exterior concrete walls)
  const wallW = Math.max(12, ppu * 0.06);
  gfx.rect(corridorLeftPx - wallW, 0, wallW, viewH).fill(0x2e3548);
  gfx.rect(corridorLeftPx - 3, 0, 3, viewH).fill(0x637194);
  gfx.rect(corridorRightPx, 0, wallW, viewH).fill(0x2e3548);
  gfx.rect(corridorRightPx, 0, 3, viewH).fill(0x637194);

  // Subtle dimming on upper and lower floors to keep active floor clearly focused
  for (let row = 0; row < params.visibleFloors; row += 1) {
    if (row === activeFloorRow) continue;
    const yTop = row * floorPx;
    const h = row === params.visibleFloors - 1 ? viewH - yTop : floorPx;
    dimGfx.rect(0, yTop, viewW, h).fill({ color: 0x050814, alpha: 0.48 });
  }
}

function drawObstacles(
  gfx: Graphics,
  obstacles: readonly Obstacle[],
  ppu: number,
  toScreenX: (x: number) => number,
  toScreenY: (y: number) => number,
) {
  gfx.clear();

  for (const obs of obstacles) {
    const sx = toScreenX(obs.x);
    const sw = obs.width * ppu;
    const sh = obs.height * ppu;
    const sy = toScreenY(obs.y + obs.height);

    if (obs.kind === 'desk') {
      // Desk legs
      const legW = Math.max(4, sw * 0.09);
      gfx.rect(sx + legW * 0.4, sy + 6, legW, sh - 6).fill(0x232938);
      gfx.rect(sx + sw - legW * 1.4, sy + 6, legW, sh - 6).fill(0x232938);
      // Desk modesty panel
      gfx.rect(sx + legW * 1.4, sy + sh * 0.25, sw - legW * 2.8, sh * 0.45).fill(0x3a2d24);
      // Warm wood tabletop
      const topH = Math.max(6, sh * 0.22);
      gfx.rect(sx, sy, sw, topH).fill(0xb98552);
      gfx.rect(sx, sy, sw, 2).fill(0xe0b27c);
      gfx.rect(sx, sy, sw, topH).stroke({ color: 0x5c3c1e, width: 1 });
      // Subtle monitor silhouette resting behind edge (purely decorative)
      const monW = sw * 0.24;
      const monH = sh * 0.28;
      gfx.rect(sx + sw * 0.38, sy - monH - 2, monW, monH).fill(0x182133);
      gfx.rect(sx + sw * 0.38, sy - monH - 2, monW, monH).stroke({ color: 0x4b5c7d, width: 1 });
      gfx.rect(sx + sw * 0.48, sy - 2, sw * 0.04, 2).fill(0x4b5c7d);
    } else {
      // Wooden crate with cross-brace
      gfx.rect(sx, sy, sw, sh).fill(0x9a6b38);
      const border = Math.max(3, Math.min(sw, sh) * 0.12);
      gfx.rect(sx, sy, sw, sh).stroke({ color: 0x593a1a, width: 2 });
      gfx.rect(sx + border, sy + border, sw - border * 2, sh - border * 2).fill(0xb27e43);
      gfx.moveTo(sx + border, sy + border)
        .lineTo(sx + sw - border, sy + sh - border)
        .stroke({ color: 0x6e4820, width: 2.5 });
      gfx.moveTo(sx + sw - border, sy + border)
        .lineTo(sx + border, sy + sh - border)
        .stroke({ color: 0x6e4820, width: 2.5 });
    }
  }
}

function drawJohn(
  gfx: Graphics,
  state: SimState,
  params: SimParams,
  ppu: number,
  toScreenX: (x: number) => number,
  toScreenY: (y: number) => number,
) {
  gfx.clear();

  const { john } = state;
  const cx = toScreenX(john.x);
  const feetY = toScreenY(john.y);
  const w = params.johnWidth * ppu;
  const h = params.johnHeight * ppu;
  const dir = john.facing;

  // Ground shadow directly beneath John
  const shadowScale = Math.max(0.4, 1 - john.y / (params.johnHeight * 2.2));
  const shadowY = toScreenY(0);
  gfx.ellipse(cx, shadowY + 2, w * 0.55 * shadowScale, Math.max(2, w * 0.14 * shadowScale)).fill({
    color: 0x000000,
    alpha: 0.35 * shadowScale,
  });

  // Walk cycle stride
  const isMoving = Math.abs(john.vx) > 0.02;
  const stride =
    john.grounded && isMoving ? Math.sin(state.time * 14) * w * 0.24 : john.grounded ? 0 : w * 0.2;

  const skin = 0xe8b48e;
  const hair = 0x4b3322;
  const tankTop = 0xf4f6f9;
  const tankShade = 0xcbd2de;
  const pants = 0x263248;

  // Bare feet & legs
  const legW = w * 0.28;
  const legTop = feetY - h * 0.42;
  const footH = Math.max(3, h * 0.08);
  const footW = w * 0.34;

  // Back leg
  const backLegX = cx - stride - legW / 2;
  gfx.rect(backLegX, legTop, legW, h * 0.35).fill(0x1d2638);
  gfx.rect(backLegX + (dir > 0 ? 0 : legW - footW), feetY - footH, footW, footH).fill(skin);

  // Front leg
  const frontLegX = cx + stride - legW / 2;
  gfx.rect(frontLegX, legTop, legW, h * 0.35).fill(pants);
  gfx.rect(frontLegX + (dir > 0 ? 0 : legW - footW), feetY - footH, footW, footH).fill(skin);

  // Torso (white tank top)
  const torsoW = w * 0.72;
  const torsoH = h * 0.36;
  const torsoX = cx - torsoW / 2;
  const torsoY = feetY - h * 0.76;
  gfx.rect(torsoX, torsoY, torsoW, torsoH).fill(tankTop);
  // Subtle tank top crease/side shade
  gfx.rect(torsoX + (dir > 0 ? 0 : torsoW * 0.7), torsoY, torsoW * 0.3, torsoH).fill(tankShade);
  // Tank top strap cutout around shoulders
  gfx.rect(cx - torsoW * 0.16, torsoY, torsoW * 0.32, torsoH * 0.18).fill(skin);

  // Arms (bare skin)
  const armW = w * 0.22;
  const armH = h * 0.26;
  gfx.rect(cx - stride * 0.5 - armW / 2, torsoY + torsoH * 0.15, armW, armH).fill(skin);

  // Head
  const headW = w * 0.58;
  const headH = h * 0.24;
  const headX = cx - headW / 2;
  const headY = torsoY - headH;
  gfx.rect(headX, headY, headW, headH).fill(skin);

  // Hair cap
  gfx.rect(headX - 1, headY - 2, headW + 2, headH * 0.36).fill(hair);

  // Eye indicating facing direction
  const eyeX = dir > 0 ? headX + headW * 0.65 : headX + headW * 0.18;
  gfx.rect(eyeX, headY + headH * 0.45, Math.max(2, headW * 0.16), Math.max(2, headH * 0.16)).fill(
    0x1b2030,
  );
}

function drawDebugOverlay(
  gfx: Graphics,
  text: Text,
  state: SimState,
  params: SimParams,
  debug: DebugRenderInfo,
  ppu: number,
  toScreenX: (x: number) => number,
  toScreenY: (y: number) => number,
) {
  gfx.clear();

  // Obstacle colliders
  for (const obs of state.corridor.obstacles) {
    const sx = toScreenX(obs.x);
    const sy = toScreenY(obs.y + obs.height);
    gfx.rect(sx, sy, obs.width * ppu, obs.height * ppu).stroke({
      color: 0xffd166,
      width: 1.5,
    });
  }

  // John collider
  const jx = toScreenX(state.john.x - params.johnWidth / 2);
  const jy = toScreenY(state.john.y + params.johnHeight);
  gfx.rect(jx, jy, params.johnWidth * ppu, params.johnHeight * ppu).stroke({
    color: 0x00ff9c,
    width: 1.5,
  });

  // Camera center & lookahead line
  const camCenterPx = toScreenX(state.camera.x);
  gfx.moveTo(camCenterPx, 0).lineTo(camCenterPx, 3 * params.floorHeight * ppu).stroke({
    color: 0x5cc8ff,
    width: 1,
  });

  text.text =
    `FPS ${debug.fps.toFixed(0)} | tick ${state.tick} | t ${state.time.toFixed(2)}s\n` +
    `x ${state.john.x.toFixed(3)} y ${state.john.y.toFixed(3)} | ` +
    `${state.john.grounded ? state.john.standingOnId : 'air'}\n` +
    `cam ${state.camera.x.toFixed(3)} (+${state.camera.lookAhead.toFixed(3)})`;
}
