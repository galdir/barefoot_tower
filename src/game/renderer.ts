import { Application, Container, Graphics, Text, TextStyle } from 'pixi.js';
import {
  DEFAULT_SIM_PARAMS,
  computeGrenadeVelocity,
  getMuzzlePosition,
  getRaceShooterMuzzle,
  getTerroristMuzzle,
  isJohnHiddenInTransport,
  predictGrenadeTrajectory,
  type Obstacle,
  type SimEvent,
  type SimParams,
  type SimState,
  type TerroristIndicatorKind,
} from '../sim/index.js';

export interface RendererHandle {
  readonly app: Application;
  render(state: SimState, params: SimParams, debug: DebugRenderInfo | null): void;
  recordEvents(events: readonly SimEvent[], simTime: number): void;
  resize(cssWidth: number, cssHeight: number): void;
  destroy(): void;
}

export interface DebugRenderInfo {
  readonly fps: number;
  readonly visible: boolean;
}

interface VisualSpark {
  x: number;
  y: number;
  color: number;
  radius: number;
  expiresAt: number;
  duration: number;
  ring?: boolean;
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
  const accessesGfx = new Graphics();
  const glassGfx = new Graphics();
  const footprintsGfx = new Graphics();
  const itemsGfx = new Graphics();
  const obstaclesGfx = new Graphics();
  const terroristsGfx = new Graphics();
  const johnGfx = new Graphics();
  const bulletsGfx = new Graphics();
  const fxGfx = new Graphics();
  const dimOverlayGfx = new Graphics();
  const floorLabels: Text[] = [];
  for (let i = 0; i < DEFAULT_SIM_PARAMS.floorCount; i += 1) {
    const label = new Text({
      text: `ANDAR ${i + 1}`,
      style: new TextStyle({
        fontFamily: 'system-ui, sans-serif',
        fontSize: 11,
        fontWeight: '700',
        fill: 0x9ab0de,
        letterSpacing: 1,
      }),
    });
    label.alpha = 0.55;
    floorLabels.push(label);
  }
  const respawnText = new Text({
    text: '',
    style: new TextStyle({
      fontFamily: 'system-ui, sans-serif',
      fontSize: 22,
      fontWeight: '800',
      fill: 0xffd166,
      stroke: { color: 0x0b1020, width: 4 },
    }),
  });
  respawnText.anchor.set(0.5, 1);
  respawnText.visible = false;
  const actionBadgeText = new Text({
    text: '',
    style: new TextStyle({
      fontFamily: 'system-ui, sans-serif',
      fontSize: 10,
      fontWeight: '800',
      fill: 0x0b1020,
      letterSpacing: 0.4,
    }),
  });
  actionBadgeText.anchor.set(0.5, 0.5);
  actionBadgeText.visible = false;
  worldLayer.addChild(
    backdropGfx,
    accessesGfx,
    glassGfx,
    footprintsGfx,
    ...floorLabels,
    obstaclesGfx,
    itemsGfx,
    terroristsGfx,
    johnGfx,
    bulletsGfx,
    fxGfx,
    dimOverlayGfx,
    respawnText,
    actionBadgeText,
  );

  const sparks: VisualSpark[] = [];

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

  const recordEvents = (events: readonly SimEvent[], simTime: number) => {
    for (const ev of events) {
      if (ev.type === 'absorb') {
        sparks.push({
          x: ev.x,
          y: ev.y,
          color: 0xd9a066,
          radius: 0.016,
          expiresAt: simTime + 0.14,
          duration: 0.14,
        });
      } else if (ev.type === 'hit') {
        if (ev.blockedByProtection || ev.damage > 0) {
          sparks.push({
            x: ev.x,
            y: ev.y,
            color: ev.blockedByProtection ? 0x6ce5ff : 0xff4d5a,
            radius: 0.032,
            expiresAt: simTime + 0.24,
            duration: 0.24,
          });
        }
      } else if (ev.type === 'vest_absorb') {
        sparks.push({
          x: ev.x,
          y: ev.y,
          color: 0xb7d3ff,
          radius: 0.04,
          expiresAt: simTime + 0.22,
          duration: 0.22,
        });
      } else if (ev.type === 'sneakers_broken') {
        sparks.push({
          x: ev.x,
          y: ev.y + 0.02,
          color: 0xffd166,
          radius: 0.035,
          expiresAt: simTime + 0.28,
          duration: 0.28,
        });
      } else if (ev.type === 'shot') {
        sparks.push({
          x: ev.x + Math.cos(ev.angle) * 0.035,
          y: ev.y + Math.sin(ev.angle) * 0.035,
          color: 0xffe89e,
          radius: 0.018,
          expiresAt: simTime + 0.08,
          duration: 0.08,
        });
      } else if (ev.type === 'stealth_takedown') {
        sparks.push({
          x: ev.x,
          y: ev.y + 0.09,
          color: 0x5ef2c8,
          radius: 0.048,
          expiresAt: simTime + 0.26,
          duration: 0.26,
        });
      } else if (ev.type === 'cushioned_landing') {
        sparks.push({
          x: ev.x,
          y: ev.y + 0.008,
          color: 0xcbd5e1,
          radius: 0.036,
          expiresAt: simTime + 0.2,
          duration: 0.2,
          ring: true,
        });
      } else if (ev.type === 'noise') {
        if (ev.source === 'glass_barefoot' || ev.source === 'glass_sneakers' || ev.source === 'jump_landing') {
          const isBarefootGlass = ev.source === 'glass_barefoot';
          sparks.push({
            x: ev.x,
            y: ev.floorIndex * DEFAULT_SIM_PARAMS.floorHeight + 0.015,
            color: isBarefootGlass ? 0x7dd3fc : ev.source === 'glass_sneakers' ? 0xbae6fd : 0xffd166,
            radius: isBarefootGlass ? 0.14 : 0.09,
            expiresAt: simTime + (isBarefootGlass ? 0.36 : 0.28),
            duration: isBarefootGlass ? 0.36 : 0.28,
            ring: true,
          });
        }
      } else if (ev.type === 'death') {
        sparks.push({
          x: ev.x,
          y: ev.y + 0.07,
          color: 0xff3b4e,
          radius: 0.06,
          expiresAt: simTime + 0.45,
          duration: 0.45,
        });
      } else if (ev.type === 'elevator_arrived') {
        sparks.push({
          x: ev.x,
          y: ev.floorIndex * DEFAULT_SIM_PARAMS.floorHeight + DEFAULT_SIM_PARAMS.floorHeight * 0.45,
          color: 0xffd166,
          radius: 0.09,
          expiresAt: simTime + 0.6,
          duration: 0.6,
        });
      } else if (ev.type === 'duct_exit') {
        sparks.push({
          x: ev.x,
          y: ev.floorIndex * DEFAULT_SIM_PARAMS.floorHeight + DEFAULT_SIM_PARAMS.floorHeight * 0.85,
          color: 0xb7d3ff,
          radius: 0.065,
          expiresAt: simTime + 0.35,
          duration: 0.35,
        });
      } else if (ev.type === 'crate_hit') {
        sparks.push({
          x: ev.x,
          y: ev.y,
          color: 0xd49c5d,
          radius: 0.024,
          expiresAt: simTime + 0.18,
          duration: 0.18,
        });
      } else if (ev.type === 'crate_break') {
        const cx = ev.x + ev.width * 0.5;
        const cy = ev.y + ev.height * 0.5;
        const offsets = [
          [-0.03, 0.02, 0xc88d4f],
          [0.03, 0.03, 0x9a6b38],
          [-0.02, -0.02, 0xe0b27c],
          [0.025, -0.015, 0x7d5329],
        ] as const;
        for (const [ox, oy, color] of offsets) {
          sparks.push({
            x: cx + ox,
            y: cy + oy,
            color,
            radius: 0.028,
            expiresAt: simTime + 0.38,
            duration: 0.38,
          });
        }
      } else if (ev.type === 'stagger') {
        sparks.push({
          x: ev.x,
          y: ev.y,
          color: 0xffd166,
          radius: 0.04,
          expiresAt: simTime + 0.3,
          duration: 0.3,
        });
      } else if (ev.type === 'explosion') {
        sparks.push({
          x: ev.x,
          y: ev.y,
          color: 0xff8c42,
          radius: ev.radius,
          expiresAt: simTime + 0.36,
          duration: 0.36,
        });
        sparks.push({
          x: ev.x,
          y: ev.y,
          color: 0xffd166,
          radius: ev.radius * 0.55,
          expiresAt: simTime + 0.22,
          duration: 0.22,
        });
      }
    }
  };

  const render = (state: SimState, activeParams: SimParams, debug: DebugRenderInfo | null) => {
    const ppu = viewW / activeParams.screenWidth;
    const camLeft = state.camera.x - activeParams.screenWidth / 2;
    const viewWorldH = (activeParams.visibleFloors * activeParams.floorHeight);
    const camTop = state.camera.y + viewWorldH / 2;

    const toScreenX = (worldX: number) => (worldX - camLeft) * ppu;
    const toScreenY = (worldY: number) => (camTop - worldY) * ppu;

    if (
      state.race &&
      (state.phase === 'race' ||
        state.phase === 'victory' ||
        state.phase === 'defeat' ||
        state.phase === 'scoreboard')
    ) {
      drawRaceBackdropAndLadder(
        backdropGfx,
        accessesGfx,
        dimOverlayGfx,
        floorLabels,
        state,
        activeParams,
        viewW,
        viewH,
        toScreenX,
        toScreenY,
      );
      drawRaceGlassPatches(glassGfx, state, ppu, toScreenX, toScreenY);
      footprintsGfx.clear();
      itemsGfx.clear();
      drawObstacles(obstaclesGfx, state.race.obstacles, ppu, toScreenX, toScreenY);
      drawRaceShooters(terroristsGfx, state, activeParams, ppu, toScreenX, toScreenY);
    } else {
      drawBackdrop(
        backdropGfx,
        accessesGfx,
        dimOverlayGfx,
        floorLabels,
        state,
        activeParams,
        viewW,
        viewH,
        ppu,
        toScreenX,
        toScreenY,
      );
      const visibleObstacles = state.building.floors.flatMap((f) => f.obstacles);
      drawGlassPatches(glassGfx, state, activeParams, viewW, viewH, ppu, toScreenX, toScreenY);
      drawFootprints(footprintsGfx, state, ppu, toScreenX, toScreenY);
      drawObstacles(obstaclesGfx, visibleObstacles, ppu, toScreenX, toScreenY);
      drawGroundItems(itemsGfx, state, ppu, toScreenX, toScreenY);
      drawTerrorists(terroristsGfx, state, activeParams, ppu, toScreenX, toScreenY);
    }
    drawJohn(johnGfx, respawnText, actionBadgeText, state, activeParams, ppu, toScreenX, toScreenY);
    drawBullets(bulletsGfx, state, ppu, toScreenX, toScreenY);
    drawGrenadesAndPreview(bulletsGfx, state, activeParams, ppu, toScreenX, toScreenY);
    drawFx(fxGfx, sparks, state, viewW, viewH, ppu, toScreenX, toScreenY);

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

  return { app, render, recordEvents, resize, destroy };
}

function drawRaceBackdropAndLadder(
  gfx: Graphics,
  accessesGfx: Graphics,
  dimGfx: Graphics,
  floorLabels: Text[],
  state: SimState,
  params: SimParams,
  viewW: number,
  viewH: number,
  toScreenX: (x: number) => number,
  toScreenY: (y: number) => number,
) {
  gfx.clear();
  accessesGfx.clear();
  dimGfx.clear();
  for (const label of floorLabels) {
    label.visible = false;
  }

  const race = state.race!;
  const yTop = toScreenY(params.floorHeight);
  const yBottom = toScreenY(0);
  const corridorPxH = yBottom - yTop;

  // Outer night sky above and below the single centered race corridor
  gfx.rect(0, 0, viewW, viewH).fill(0x090d1a);
  // Active centered corridor interior
  gfx.rect(0, yTop, viewW, corridorPxH).fill(0x1e263b);
  gfx.rect(0, yTop + corridorPxH * 0.68, viewW, corridorPxH * 0.32).fill(0x171e30);
  // Concrete ceiling & floor slabs
  gfx.rect(0, yTop - 6, viewW, 8).fill(0x334155);
  gfx.rect(0, yBottom, viewW, 10).fill(0x475569);
  gfx.rect(0, yBottom, viewW, 2).fill(0x94a3b8);

  // Subtle sector boundary markers at x = 5 and x = 10
  for (let s = 1; s < 3; s += 1) {
    const sx = toScreenX(s * race.sectorWidth);
    if (sx < -10 || sx > viewW + 10) continue;
    gfx.moveTo(sx, yTop).lineTo(sx, yBottom).stroke({ color: 0x38bdf8, width: 2, alpha: 0.35 });
  }

  // Roof ladder goal at the right end of the corridor
  const ladLeft = toScreenX(race.ladderX - race.ladderHalfWidth * 0.6);
  const ladRight = toScreenX(race.ladderX + race.ladderHalfWidth * 0.6);
  const ladW = ladRight - ladLeft;
  accessesGfx.rect(ladLeft, yTop, ladW, corridorPxH).fill({ color: 0x22c55e, alpha: 0.14 });
  accessesGfx.moveTo(ladLeft, yTop).lineTo(ladLeft, yBottom).stroke({ color: 0xfacc15, width: 3 });
  accessesGfx.moveTo(ladRight, yTop).lineTo(ladRight, yBottom).stroke({ color: 0xfacc15, width: 3 });
  const rungCount = 8;
  for (let r = 1; r <= rungCount; r += 1) {
    const ry = yTop + (corridorPxH / (rungCount + 1)) * r;
    accessesGfx.moveTo(ladLeft, ry).lineTo(ladRight, ry).stroke({ color: 0xfde047, width: 2 });
  }
  // Subtle roof glow beacon above the ladder
  accessesGfx.circle((ladLeft + ladRight) * 0.5, yTop + 10, 7).fill({ color: 0x4ade80, alpha: 0.85 });

  // Soft vignette bands above and below the single corridor to preserve focus
  dimGfx.rect(0, 0, viewW, Math.max(0, yTop - 6)).fill({ color: 0x050812, alpha: 0.65 });
  dimGfx.rect(0, yBottom + 10, viewW, Math.max(0, viewH - (yBottom + 10))).fill({
    color: 0x050812,
    alpha: 0.65,
  });
}

function drawRaceGlassPatches(
  gfx: Graphics,
  state: SimState,
  ppu: number,
  toScreenX: (x: number) => number,
  toScreenY: (y: number) => number,
) {
  gfx.clear();
  const race = state.race;
  if (!race) return;
  const floorY = toScreenY(0);
  for (const patch of race.glassPatches) {
    const sx = toScreenX(patch.x);
    const sw = patch.width * ppu;
    gfx.rect(sx, floorY - 3, sw, 5).fill({ color: 0x67e8f9, alpha: 0.72 });
    const shards = Math.max(3, Math.floor(sw / 14));
    for (let i = 0; i < shards; i += 1) {
      const px = sx + (i + 0.35) * (sw / shards);
      gfx.moveTo(px - 3, floorY - 1)
        .lineTo(px, floorY - 7)
        .lineTo(px + 3, floorY - 1)
        .fill(0xcffafe);
    }
  }
}

function drawRaceShooters(
  gfx: Graphics,
  state: SimState,
  params: SimParams,
  ppu: number,
  toScreenX: (x: number) => number,
  toScreenY: (y: number) => number,
) {
  gfx.clear();
  const race = state.race;
  if (!race) return;

  const w = params.johnWidth * ppu;
  for (const shooter of race.shooters) {
    if (!shooter.alive) continue;
    const h = shooter.height * ppu;
    const cx = toScreenX(shooter.x);
    const bottomY = toScreenY(shooter.y);
    const topY = bottomY - h;

    // Distinct telegraph warning line & badge by shot height
    if (shooter.phase === 'warning') {
      const muzzle = getRaceShooterMuzzle(shooter, params);
      const my = toScreenY(muzzle.y);
      const isLow = shooter.shotHeight === 'low';
      const warnColor = isLow ? 0xf59e0b : 0xef4444;
      const lineLen = 0.42 * ppu;
      const startX = cx + shooter.facing * (w * 0.55);
      for (let seg = 0; seg < 6; seg += 1) {
        const x0 = startX + shooter.facing * (seg * (lineLen / 6));
        const x1 = x0 + shooter.facing * (lineLen / 10);
        gfx.moveTo(x0, my).lineTo(x1, my).stroke({ color: warnColor, width: 2.5, alpha: 0.9 });
      }
      // Height badge above shooter head (down arrow for low, up arrow for high)
      const by = topY - 12;
      if (isLow) {
        gfx.moveTo(cx - 6, by - 5)
          .lineTo(cx + 6, by - 5)
          .lineTo(cx, by + 4)
          .closePath()
          .fill(warnColor);
      } else {
        gfx.moveTo(cx - 6, by + 4)
          .lineTo(cx + 6, by + 4)
          .lineTo(cx, by - 5)
          .closePath()
          .fill(warnColor);
      }
    }

    const bodyColor =
      shooter.hitFlashRemaining > 0
        ? 0xffffff
        : shooter.pose === 'crouched'
          ? 0xd97706
          : shooter.pose === 'mezzanine'
            ? 0xbe123c
            : 0x991b1b;
    gfx.rect(cx - w * 0.5, topY + h * 0.25, w, h * 0.75).fill(bodyColor);
    gfx.circle(cx, topY + h * 0.2, Math.max(4, w * 0.34)).fill(0xf1c27d);
    // Weapon barrel aligned with facing & shotHeight
    const muzzle = getRaceShooterMuzzle(shooter, params);
    const my = toScreenY(muzzle.y);
    gfx.rect(
      shooter.facing > 0 ? cx : cx - w * 0.72,
      my - 2,
      w * 0.72,
      4,
    ).fill(0x111827);
  }
}

function drawBackdrop(
  gfx: Graphics,
  accessesGfx: Graphics,
  dimGfx: Graphics,
  floorLabels: Text[],
  state: SimState,
  _params: SimParams,
  viewW: number,
  viewH: number,
  ppu: number,
  toScreenX: (x: number) => number,
  toScreenY: (y: number) => number,
) {
  gfx.clear();
  accessesGfx.clear();
  dimGfx.clear();

  const { building, john } = state;
  const floorH = building.floorHeight;
  const floorPx = floorH * ppu;
  const corridorLeftPx = toScreenX(0);
  const corridorRightPx = toScreenX(building.floorWidth);
  const corridorW = corridorRightPx - corridorLeftPx;

  // Draw all 5 building floors (clipped naturally by the 3-floor viewport)
  for (const floor of building.floors) {
    const yTop = toScreenY(floor.baseY + floor.height);
    const yBottom = toScreenY(floor.baseY);
    if (yBottom < -20 || yTop > viewH + 20) {
      const label = floorLabels[floor.index];
      if (label) label.visible = false;
      continue;
    }
    const isActive = floor.index === john.floorIndex;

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
    for (let wx = 0.22; wx < building.floorWidth - 0.1; wx += windowSpacing) {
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
    for (let lx = 0.35; lx < building.floorWidth; lx += 0.7) {
      const sx = toScreenX(lx);
      const lw = 0.18 * ppu;
      if (sx + lw < 0 || sx > viewW) continue;
      gfx.rect(sx, yTop + 4, lw, 5).fill(isActive ? 0xd9e8ff : 0x5c6f94);
    }

    // Vertical structural pillar lines every 1 screen width for clear spatial reference
    for (let px = 0; px <= building.floorWidth; px += 1) {
      const sx = toScreenX(px);
      if (sx < -20 || sx > viewW + 20) continue;
      gfx.rect(sx - 4, yTop, 8, floorPx).fill(isActive ? 0x2b344d : 0x1b2236);
    }

    // Central elevator door with live open/close animation and arrival beacon
    const elev = floor.elevator;
    const elevDoorState = state.elevatorDoors[floor.index];
    const openProgress = elevDoorState ? elevDoorState.openProgress : 1;
    const arrivalActive = elevDoorState ? elevDoorState.arrivalSignalRemaining > 0 : false;
    const elevW = elev.width * ppu;
    const elevH = floorPx * 0.66;
    const elevX = toScreenX(elev.x - elev.width / 2);
    const slabH = Math.max(8, floorPx * 0.08);
    const elevY = yBottom - slabH - elevH;
    // Outer frame & dark interior cab
    accessesGfx.rect(elevX - 4, elevY - 8, elevW + 8, elevH + 8).fill(0x28324a);
    accessesGfx.rect(elevX, elevY, elevW, elevH).fill(arrivalActive ? 0x26324d : 0x101726);
    // Sliding left & right door leaves (openProgress=0 closed, 1 open)
    const closedLeafW = elevW * 0.5;
    const leafW = Math.max(4, closedLeafW * (1 - openProgress * 0.88));
    accessesGfx.rect(elevX, elevY, leafW, elevH).fill(0x4a5a78);
    accessesGfx.rect(elevX + elevW - leafW, elevY, leafW, elevH).fill(0x4a5a78);
    accessesGfx.rect(elevX, elevY, elevW, elevH).stroke({
      color: arrivalActive ? 0xffd166 : 0x8ea4c9,
      width: arrivalActive ? 2.5 : 1.5,
    });
    // Elevator call / arrival indicator light
    const beaconPulse = arrivalActive ? 0.5 + 0.5 * Math.sin(state.time * 22) : 0;
    accessesGfx
      .circle(elevX + elevW / 2, elevY - 4, arrivalActive ? 4 + beaconPulse * 2 : 2.5)
      .fill(arrivalActive ? 0xffd166 : 0xf5b942);
    if (arrivalActive) {
      accessesGfx
        .circle(elevX + elevW / 2, elevY + elevH * 0.5, elevW * (0.45 + beaconPulse * 0.25))
        .stroke({ color: 0xffd166, width: 2, alpha: 0.55 - beaconPulse * 0.2 });
    }

    // Alternating duct entrance grate (wall/floor level) and ceiling exit vent
    const duct = floor.duct;
    const ductW = duct.width * ppu;
    const ductH = floorPx * 0.28;
    const ductX = toScreenX(duct.x - duct.width / 2);
    const ductY = yBottom - slabH - ductH - 4;
    accessesGfx.rect(ductX, ductY, ductW, ductH).fill(0x1f2a3d);
    accessesGfx.rect(ductX, ductY, ductW, ductH).stroke({ color: 0x6780a6, width: 1.5 });
    for (let gy = ductY + 5; gy < ductY + ductH - 3; gy += 6) {
      accessesGfx.moveTo(ductX + 3, gy).lineTo(ductX + ductW - 3, gy).stroke({
        color: 0x88a4cc,
        width: 1.5,
      });
    }

    // Ceiling exit vent on the opposite side (shakes and drops dust during last 0.5 s of duct trip)
    const activeDuctWarning =
      state.john.ductTrip !== null &&
      state.john.ductTrip.warningActive &&
      state.john.ductTrip.targetFloor === floor.index;
    const shakeX = activeDuctWarning ? Math.sin(state.time * 65) * 3 : 0;
    const exitX = toScreenX(duct.exitX - duct.width / 2) + shakeX;
    const exitH = 10;
    accessesGfx.rect(exitX, yTop + 2, ductW, exitH).fill(activeDuctWarning ? 0x3b4863 : 0x1c2536);
    accessesGfx.rect(exitX, yTop + 2, ductW, exitH).stroke({
      color: activeDuctWarning ? 0xffd166 : 0x5c7399,
      width: activeDuctWarning ? 2 : 1.5,
    });
    if (activeDuctWarning) {
      for (let p = 0; p < 5; p += 1) {
        const px = exitX + ductW * ((p + 0.5) / 5) + Math.sin(state.time * 19 + p * 2.1) * 4;
        const dropFrac = ((state.time * 3.4 + p * 0.27) % 1);
        const py = yTop + exitH + 4 + dropFrac * (floorPx * 0.45);
        accessesGfx.circle(px, py, 2.5 - dropFrac * 1.1).fill({
          color: 0xd8d2c5,
          alpha: (1 - dropFrac) * 0.85,
        });
      }
    }

    // Floor slab
    gfx.rect(0, yBottom - slabH, viewW, slabH).fill(0x3a435a);
    gfx.rect(0, yBottom - slabH, viewW, 3).fill(isActive ? 0x7381a3 : 0x45506b);

    // Subtle floor label on the wall
    const label = floorLabels[floor.index];
    if (label) {
      label.visible = true;
      label.x = Math.max(10, Math.min(viewW - 64, toScreenX(0.46)));
      label.y = yTop + 12;
      label.alpha = isActive ? 0.9 : 0.4;
      label.style.fill = isActive ? 0xffd166 : 0x8ea4c9;
    }

    // Subtle dimming on adjacent (non-active) floors
    if (!isActive) {
      dimGfx.rect(0, yTop, viewW, floorPx).fill({ color: 0x050814, alpha: 0.42 });
    }
  }

  // Draw inclined zigzag stairwells with steps and handrails spanning all 5 floors
  const stepsPerFlight = 8;
  const railOffsetPx = Math.max(12, floorPx * 0.24);
  for (const stair of building.stairs) {
    const wellLeftPx = toScreenX(stair.minX);
    const wellRightPx = toScreenX(stair.maxX);
    if (wellRightPx < -30 || wellLeftPx > viewW + 30) continue;

    const wellTopY = toScreenY(stair.topFloor * floorH);
    const wellBotY = toScreenY(stair.bottomFloor * floorH);
    const isClimbingHere = john.onStairId === stair.id;
    const stringerColor = isClimbingHere ? 0xffd166 : 0x8ea4c9;
    const stepColor = isClimbingHere ? 0xffe08a : 0x9ab0de;
    const riserColor = isClimbingHere ? 0x9c6e18 : 0x3b4a68;
    const railColor = isClimbingHere ? 0xffd166 : 0xa5b4cf;
    const postColor = isClimbingHere ? 0xf5b942 : 0x5c7399;

    // Slight stairwell backing spanning the full protected projection
    accessesGfx
      .rect(wellLeftPx - 4, wellTopY, wellRightPx - wellLeftPx + 8, wellBotY - wellTopY)
      .fill({ color: 0x0a1020, alpha: isClimbingHere ? 0.56 : 0.38 });

    for (const flight of stair.flights) {
      const x0 = toScreenX(flight.startX);
      const y0 = toScreenY(flight.startY);
      const x1 = toScreenX(flight.endX);
      const y1 = toScreenY(flight.endY);
      if (y0 < -railOffsetPx - 20 || y1 > viewH + railOffsetPx + 20) continue;

      const isActiveFlight =
        isClimbingHere && john.y >= flight.startY - 1e-4 && john.y <= flight.endY + 1e-4;
      const dx = (x1 - x0) / stepsPerFlight;
      const dy = (y1 - y0) / stepsPerFlight;
      const treadW = Math.max(4, Math.abs(dx));
      const treadLeftOffset = dx >= 0 ? 0 : dx;

      // Diagonal stringer underside beam
      accessesGfx.moveTo(x0, y0 + 2).lineTo(x1, y1 + 2).stroke({
        color: isActiveFlight ? 0xffd166 : stringerColor,
        width: isActiveFlight ? 4 : 3,
        alpha: isClimbingHere ? 0.95 : 0.72,
      });

      // Stepped treads and risers
      for (let s = 0; s < stepsPerFlight; s += 1) {
        const sx = x0 + dx * s;
        const sy = y0 + dy * s;
        // Riser (vertical face up to next tread)
        accessesGfx
          .rect(sx + treadLeftOffset, sy + dy, treadW, -dy)
          .fill({ color: riserColor, alpha: isActiveFlight ? 0.78 : 0.45 });
        // Tread (horizontal top edge)
        accessesGfx
          .moveTo(sx, sy + dy)
          .lineTo(sx + dx, sy + dy)
          .stroke({
            color: isActiveFlight ? 0xffe9a3 : stepColor,
            width: isActiveFlight ? 3 : 2.5,
          });
      }

      // Handrail posts (start, middle, end)
      for (const frac of [0, 0.5, 1]) {
        const px = x0 + (x1 - x0) * frac;
        const py = y0 + (y1 - y0) * frac;
        accessesGfx.moveTo(px, py).lineTo(px, py - railOffsetPx).stroke({
          color: postColor,
          width: 1.5,
          alpha: isClimbingHere ? 0.95 : 0.65,
        });
      }

      // Sloped handrail
      accessesGfx
        .moveTo(x0, y0 - railOffsetPx)
        .lineTo(x1, y1 - railOffsetPx)
        .stroke({
          color: isActiveFlight ? 0xffe07d : railColor,
          width: isActiveFlight ? 3 : 2,
          alpha: isClimbingHere ? 1 : 0.8,
        });

      // Highlight landing marker at each flight junction (floor entry/exit point)
      accessesGfx.circle(x0, y0 - 2, isClimbingHere ? 4 : 3).fill({
        color: isClimbingHere ? 0xffd166 : 0x8ea4c9,
        alpha: 0.85,
      });
      if (flight.toFloor === stair.topFloor) {
        accessesGfx.circle(x1, y1 - 2, isClimbingHere ? 4 : 3).fill({
          color: isClimbingHere ? 0xffd166 : 0x8ea4c9,
          alpha: 0.85,
        });
      }
    }
  }

  // Corridor boundary walls (left and right exterior concrete walls)
  const wallW = Math.max(12, ppu * 0.06);
  gfx.rect(corridorLeftPx - wallW, 0, wallW, viewH).fill(0x2e3548);
  gfx.rect(corridorLeftPx - 3, 0, 3, viewH).fill(0x637194);
  gfx.rect(corridorRightPx, 0, wallW, viewH).fill(0x2e3548);
  gfx.rect(corridorRightPx, 0, 3, viewH).fill(0x637194);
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
    } else if (obs.kind === 'metal_crate') {
      // Reflective steel crate with rivets
      gfx.rect(sx, sy, sw, sh).fill(0x52657d);
      const border = Math.max(3, Math.min(sw, sh) * 0.12);
      gfx.rect(sx, sy, sw, sh).stroke({ color: 0xaad6f5, width: 2 });
      gfx.rect(sx + border, sy + border, sw - border * 2, sh - border * 2).fill(0x6b829e);
      gfx.moveTo(sx + border, sy + border)
        .lineTo(sx + sw - border, sy + sh - border)
        .stroke({ color: 0x3b4a5e, width: 2 });
      // Metallic highlight sheen
      gfx.rect(sx + 3, sy + 3, sw - 6, 3).fill(0xd7efff);
    } else if (obs.kind === 'platform') {
      // One-way mezzanine / scaffold deck with slender metal truss legs
      gfx.rect(sx, sy, sw, sh).fill(0x64748b);
      gfx.rect(sx, sy, sw, Math.max(2, sh * 0.25)).fill(0xcbd5e1);
      gfx.rect(sx, sy, sw, sh).stroke({ color: 0x1e293b, width: 1 });
      const legBottom = toScreenY(0);
      gfx.moveTo(sx + 4, sy + sh).lineTo(sx + 4, legBottom).stroke({ color: 0x475569, width: 2 });
      gfx.moveTo(sx + sw - 4, sy + sh)
        .lineTo(sx + sw - 4, legBottom)
        .stroke({ color: 0x475569, width: 2 });
    } else if (obs.kind === 'closed_door') {
      // Closed metallic elevator door
      gfx.rect(sx, sy, sw, sh).fill(0x475569);
      gfx.rect(sx, sy, sw, sh).stroke({ color: 0xaad6f5, width: 2 });
      gfx.moveTo(sx + sw / 2, sy).lineTo(sx + sw / 2, sy + sh).stroke({
        color: 0x1e293b,
        width: 2,
      });
    } else {
      // Destructible wooden crate with cross-brace and progressive crack visuals
      const maxHp = obs.maxHp ?? DEFAULT_SIM_PARAMS.crateMaxHp;
      const hp = obs.hp ?? maxHp;
      const dmgStage = Math.max(0, maxHp - hp);
      const outerFill = dmgStage >= 2 ? 0x734b24 : dmgStage === 1 ? 0x885c2e : 0x9a6b38;
      const innerFill = dmgStage >= 2 ? 0x8c5f30 : dmgStage === 1 ? 0xa16f39 : 0xb27e43;
      gfx.rect(sx, sy, sw, sh).fill(outerFill);
      const border = Math.max(3, Math.min(sw, sh) * 0.12);
      gfx.rect(sx, sy, sw, sh).stroke({ color: 0x593a1a, width: 2 });
      gfx.rect(sx + border, sy + border, sw - border * 2, sh - border * 2).fill(innerFill);
      gfx.moveTo(sx + border, sy + border)
        .lineTo(sx + sw - border, sy + sh - border)
        .stroke({ color: 0x6e4820, width: 2.5 });
      gfx.moveTo(sx + sw - border, sy + border)
        .lineTo(sx + border, sy + sh - border)
        .stroke({ color: 0x6e4820, width: 2.5 });
      if (dmgStage >= 1) {
        gfx
          .moveTo(sx + sw * 0.28, sy + sh * 0.18)
          .lineTo(sx + sw * 0.48, sy + sh * 0.44)
          .lineTo(sx + sw * 0.38, sy + sh * 0.68)
          .stroke({ color: 0x2a1808, width: 2 });
      }
      if (dmgStage >= 2) {
        gfx
          .moveTo(sx + sw * 0.72, sy + sh * 0.2)
          .lineTo(sx + sw * 0.56, sy + sh * 0.5)
          .lineTo(sx + sw * 0.76, sy + sh * 0.8)
          .stroke({ color: 0x1e1005, width: 2.5 });
        gfx
          .moveTo(sx + sw * 0.15, sy + sh * 0.56)
          .lineTo(sx + sw * 0.46, sy + sh * 0.52)
          .stroke({ color: 0x1e1005, width: 2 });
      }
    }
  }
}

function drawBullets(
  gfx: Graphics,
  state: SimState,
  ppu: number,
  toScreenX: (x: number) => number,
  toScreenY: (y: number) => number,
) {
  gfx.clear();
  for (const b of state.bullets) {
    const bx = toScreenX(b.x);
    const by = toScreenY(b.y);
    const speed = Math.hypot(b.vx, b.vy) || 1;
    const ux = b.vx / speed;
    const uy = b.vy / speed;
    const tailLen = Math.max(8, 0.032 * ppu);
    const tx = bx - ux * tailLen;
    const ty = by + uy * tailLen;
    const color = b.shotHeight === 'low' ? 0xffb347 : 0xffe07d;

    gfx.moveTo(tx, ty).lineTo(bx, by).stroke({ color, width: 3, alpha: 0.8 });
    gfx.circle(bx, by, Math.max(2.5, 0.0055 * ppu)).fill(0xffffff);
    gfx.circle(bx, by, Math.max(3.5, 0.008 * ppu)).stroke({ color, width: 1.5, alpha: 0.9 });
  }
}

function drawFx(
  gfx: Graphics,
  sparks: VisualSpark[],
  state: SimState,
  viewW: number,
  viewH: number,
  ppu: number,
  toScreenX: (x: number) => number,
  toScreenY: (y: number) => number,
) {
  gfx.clear();
  const now = state.time;
  let writeIdx = 0;
  for (let i = 0; i < sparks.length; i += 1) {
    const s = sparks[i];
    if (s.expiresAt <= now) continue;
    sparks[writeIdx++] = s;
    const life = Math.max(0, Math.min(1, (s.expiresAt - now) / s.duration));
    const sx = toScreenX(s.x);
    const sy = toScreenY(s.y);
    const r = s.ring
      ? s.radius * ppu * (0.25 + (1 - life) * 0.75)
      : s.radius * ppu * (1.2 - life * 0.5);
    if (s.ring) {
      gfx.circle(sx, sy, r).stroke({ color: s.color, width: 2, alpha: life * 0.7 });
    } else {
      gfx.circle(sx, sy, r).fill({ color: s.color, alpha: life * 0.75 });
    }
  }
  sparks.length = writeIdx;

  // Brief red screen border flash when John takes damage
  if (state.john.hitFlashRemaining > 0) {
    const alpha = Math.min(0.45, state.john.hitFlashRemaining * 1.8);
    gfx.rect(0, 0, viewW, viewH).stroke({ color: 0xff3b4e, width: 10, alpha });
  }
}

function drawJohn(
  gfx: Graphics,
  respawnText: Text,
  actionBadgeText: Text,
  state: SimState,
  params: SimParams,
  ppu: number,
  toScreenX: (x: number) => number,
  toScreenY: (y: number) => number,
) {
  gfx.clear();

  const { john } = state;

  if (!john.alive) {
    const dx = toScreenX(john.deathX);
    const dy = toScreenY(john.deathY);
    const w = params.johnWidth * ppu;
    // Fallen silhouette
    gfx.rect(dx - w * 0.65, dy - w * 0.25, w * 1.3, w * 0.25).fill({ color: 0x8f2836, alpha: 0.7 });
    respawnText.visible = true;
    respawnText.x = dx;
    respawnText.y = dy - w * 0.55;
    respawnText.text = `${Math.ceil(john.respawnRemaining)}`;
    actionBadgeText.visible = false;
    return;
  }

  // Hide John while traveling inside a closed elevator or duct
  if (isJohnHiddenInTransport(john)) {
    respawnText.visible = false;
    actionBadgeText.visible = false;
    return;
  }

  respawnText.visible = false;

  const cx = toScreenX(john.x);
  const feetY = toScreenY(john.y);
  const w = params.johnWidth * ppu;
  const fullH = params.johnHeight * ppu;
  const h = john.crouching ? fullH * params.crouchHeightFraction : fullH;
  const dir = john.facing;

  // Ground shadow directly beneath John (hidden when climbing mid-stair)
  if (!john.onStairId) {
    const floorBaseY = john.floorIndex * state.building.floorHeight;
    const shadowScale = Math.max(0.4, 1 - (john.y - floorBaseY) / (params.johnHeight * 2.2));
    const shadowY = toScreenY(floorBaseY);
    gfx.ellipse(cx, shadowY + 2, w * 0.55 * shadowScale, Math.max(2, w * 0.14 * shadowScale)).fill({
      color: 0x000000,
      alpha: 0.35 * shadowScale,
    });
  }

  // Walk cycle stride (slower, tighter shuffle while crouch-walking)
  const isMoving = Math.abs(john.vx) > 0.02;
  const strideFreq = john.crouching ? 8 : 14;
  const strideAmp = john.crouching ? 0.13 : 0.24;
  const stride =
    john.grounded && isMoving ? Math.sin(state.time * strideFreq) * w * strideAmp : john.grounded ? 0 : w * 0.2;

  const hurt = john.hitFlashRemaining > 0;
  const skin = hurt ? 0xff9aa2 : 0xe8b48e;
  const hair = 0x4b3322;
  const tankTop = hurt ? 0xff5a67 : 0xf4f6f9;
  const tankShade = hurt ? 0xd43b49 : 0xcbd2de;
  const pants = 0x263248;

  // Bare feet or equipped sneakers
  const legW = w * 0.28;
  const legTop = feetY - h * 0.42;
  const footH = Math.max(3, h * 0.08);
  const footW = w * 0.34;
  const footColor = john.sneakers > 0 ? 0x56cfe1 : skin;

  // Back leg
  const backLegX = cx - stride - legW / 2;
  gfx.rect(backLegX, legTop, legW, h * 0.35).fill(0x1d2638);
  gfx.rect(backLegX + (dir > 0 ? 0 : legW - footW), feetY - footH, footW, footH).fill(footColor);

  // Front leg
  const frontLegX = cx + stride - legW / 2;
  gfx.rect(frontLegX, legTop, legW, h * 0.35).fill(pants);
  gfx.rect(frontLegX + (dir > 0 ? 0 : legW - footW), feetY - footH, footW, footH).fill(footColor);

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
  // Equipped ballistic vest overlay
  if (john.vest > 0) {
    const vestH = torsoH * 0.82;
    const vestY = torsoY + torsoH * 0.12;
    gfx.rect(torsoX - 1, vestY, torsoW + 2, vestH).fill({ color: 0x3b4f6e, alpha: 0.92 });
    gfx.rect(torsoX - 1, vestY, torsoW + 2, vestH).stroke({ color: 0x8fb8ff, width: 1.5 });
  }

  // Horizontal arm & pistol (chest height standing, leg height crouched)
  const muzzle = getMuzzlePosition(john, params);
  const muzzleX = toScreenX(muzzle.x);
  const muzzleY = toScreenY(muzzle.y);
  const armLen = w * 0.42;
  const gunLen = w * 0.48;
  gfx
    .moveTo(muzzleX, muzzleY)
    .lineTo(muzzleX + dir * armLen, muzzleY)
    .stroke({ color: skin, width: Math.max(3, w * 0.16) });
  gfx
    .moveTo(muzzleX + dir * armLen, muzzleY)
    .lineTo(muzzleX + dir * (armLen + gunLen), muzzleY)
    .stroke({ color: 0xc8d2e0, width: Math.max(2.5, w * 0.12) });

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

  // Spawn protection aura (2 s invulnerability ring)
  if (john.spawnProtectionRemaining > 0) {
    const pulse = 0.35 + 0.25 * Math.sin(state.time * 16);
    gfx.ellipse(cx, feetY - h * 0.5, w * 0.72, h * 0.62).stroke({
      color: 0x6ce5ff,
      width: 2,
      alpha: pulse,
    });
  }

  // Local red arrow (machine gun) and blue arrow (access card) over John when carried
  const hasJohnMg = john.specialWeapon === 'machine_gun' && john.specialAmmo > 0;
  if (hasJohnMg || john.hasCard) {
    const arrowY = john.contextualAction ? headY - 34 : headY - 12;
    drawCarrierArrows(gfx, cx, arrowY, state.time, hasJohnMg, john.hasCard);
  }

  // Contextual upward action icon badge above John (weapon / elevator / duct / stair)
  if (john.contextualAction) {
    const badgeLabel =
      john.contextualAction === 'weapon'
        ? '▲ ARMA'
        : john.contextualAction === 'elevator'
          ? '▲ ELEV'
          : john.contextualAction === 'duct'
            ? '▲ DUTO'
            : '▲ ESCADA';
    const badgeW = john.contextualAction === 'stair' ? 60 : 52;
    const badgeH = 18;
    const badgeX = cx;
    const badgeY = headY - 18;
    gfx
      .roundRect(badgeX - badgeW / 2, badgeY - badgeH / 2, badgeW, badgeH, 5)
      .fill({ color: 0xffd166, alpha: 0.94 });
    gfx
      .roundRect(badgeX - badgeW / 2, badgeY - badgeH / 2, badgeW, badgeH, 5)
      .stroke({ color: 0x0b1020, width: 1.5 });
    actionBadgeText.visible = true;
    actionBadgeText.text = badgeLabel;
    actionBadgeText.x = badgeX;
    actionBadgeText.y = badgeY;
  } else {
    actionBadgeText.visible = false;
  }
}

function drawTerrorists(
  gfx: Graphics,
  state: SimState,
  params: SimParams,
  ppu: number,
  toScreenX: (x: number) => number,
  toScreenY: (y: number) => number,
) {
  gfx.clear();
  const w = params.johnWidth * ppu;
  const fullH = params.johnHeight * ppu;

  for (const t of state.terrorists) {
    if (!t.alive) continue;
    const telegraphingJump = t.jumpShotTelegraphRemaining > 0;
    const baseH = t.crouching ? fullH * params.crouchHeightFraction : fullH;
    const h = telegraphingJump ? baseH * 0.86 : baseH;
    const cx = toScreenX(t.x);
    const feetY = toScreenY(t.y);
    const floorBaseY = state.building.floors[t.floorIndex].baseY;
    const viewW = params.screenWidth * ppu;
    if (cx < -w * 2 || cx > viewW + w * 2) continue;
    const dir = t.facing;
    const hurt = t.hitFlashRemaining > 0;
    const staggered = t.staggerRemaining > 0;
    const flinching = t.flinchRemaining > 0;
    const stunShake = staggered ? Math.sin(state.time * 42 + t.x * 10) * 2.5 : 0;
    const flinchRecoil = flinching && !staggered ? -t.facing * Math.max(2, w * 0.08) : 0;
    const drawCx = cx + stunShake + flinchRecoil;

    // Ground shadow stays anchored on the floor slab during jump-shots
    const lift = Math.max(0, t.y - floorBaseY);
    const shadowScale = Math.max(0.45, 1 - lift / (params.johnHeight * 1.6));
    const shadowY = toScreenY(floorBaseY);
    gfx.ellipse(drawCx, shadowY + 2, w * 0.52 * shadowScale, Math.max(2, w * 0.13 * shadowScale)).fill({
      color: 0x000000,
      alpha: 0.32 * shadowScale,
    });

    const isMoving = Math.abs(t.vx) > 0.02;
    const stride = isMoving ? Math.sin(state.time * (t.mode === 'chase' ? 14 : 9) + t.x * 5) * w * 0.22 : 0;

    // Distinct dark tactical outfit & boots (unlike barefoot white-tank-top John)
    const jacket = hurt ? 0xff6b78 : staggered ? 0x6b5b2a : t.mode === 'chase' ? 0x5c2c35 : 0x3b4252;
    const jacketShade = hurt ? 0xd94452 : staggered ? 0x4a3e1c : t.mode === 'chase' ? 0x3f1d24 : 0x2a303c;
    const pants = 0x1e2430;
    const boots = 0x11151d;
    const skin = hurt ? 0xffa6ad : 0xd9a786;

    const legW = w * 0.28;
    const legTop = feetY - h * 0.42;
    const bootH = Math.max(3, h * 0.09);
    const bootW = w * 0.36;

    // Back leg + boot
    const backLegX = drawCx - stride - legW / 2;
    gfx.rect(backLegX, legTop, legW, h * 0.34).fill(0x161b24);
    gfx.rect(backLegX + (dir > 0 ? 0 : legW - bootW), feetY - bootH, bootW, bootH).fill(boots);

    // Front leg + boot
    const frontLegX = drawCx + stride - legW / 2;
    gfx.rect(frontLegX, legTop, legW, h * 0.34).fill(pants);
    gfx.rect(frontLegX + (dir > 0 ? 0 : legW - bootW), feetY - bootH, bootW, bootH).fill(boots);

    // Torso (dark tactical jacket)
    const torsoW = w * 0.74;
    const torsoH = h * 0.36;
    const torsoX = drawCx - torsoW / 2;
    const torsoY = feetY - h * 0.76;
    gfx.rect(torsoX, torsoY, torsoW, torsoH).fill(jacket);
    gfx.rect(torsoX + (dir > 0 ? 0 : torsoW * 0.68), torsoY, torsoW * 0.32, torsoH).fill(jacketShade);
    if (t.vest > 0) {
      gfx.rect(torsoX - 1, torsoY + torsoH * 0.1, torsoW + 2, torsoH * 0.8).stroke({
        color: 0x8fb8ff,
        width: 1.5,
      });
    }

    // Weapon arm & pistol
    const muzzle = getTerroristMuzzle(t, params);
    const muzzleX = toScreenX(muzzle.x) + stunShake;
    const muzzleY = toScreenY(muzzle.y) + (telegraphingJump ? baseH * 0.1 : 0);
    const armLen = w * 0.4;
    const gunLen = w * 0.46;
    gfx
      .moveTo(muzzleX, muzzleY)
      .lineTo(muzzleX + dir * armLen, muzzleY)
      .stroke({ color: jacket, width: Math.max(3, w * 0.16) });
    gfx
      .moveTo(muzzleX + dir * armLen, muzzleY)
      .lineTo(muzzleX + dir * (armLen + gunLen), muzzleY)
      .stroke({ color: 0xaab4c4, width: Math.max(2.5, w * 0.11) });

    // Head with dark balaclava/cap silhouette
    const headW = w * 0.56;
    const headH = h * 0.24;
    const headX = drawCx - headW / 2;
    const headY = torsoY - headH;
    gfx.rect(headX, headY, headW, headH).fill(skin);
    gfx.rect(headX - 1, headY - 2, headW + 2, headH * 0.45).fill(0x232936);

    const eyeX = dir > 0 ? headX + headW * 0.65 : headX + headW * 0.18;
    gfx.rect(eyeX, headY + headH * 0.52, Math.max(2, headW * 0.16), Math.max(2, headH * 0.15)).fill(
      staggered ? 0xffd166 : t.mode === 'chase' ? 0xff4d5a : 0x11151d,
    );

    // Orbiting stun indicator above head while staggered
    if (staggered) {
      const orbitY = headY - 8;
      const orbitRx = w * 0.42;
      for (let s = 0; s < 3; s += 1) {
        const ang = state.time * 10 + (s * Math.PI * 2) / 3;
        const sx = drawCx + Math.cos(ang) * orbitRx;
        const sy = orbitY + Math.sin(ang) * 3;
        gfx.circle(sx, sy, Math.max(2, w * 0.09)).fill({ color: 0xffd166, alpha: 0.95 });
      }
    }

    // Visual jump-shot telegraph (legible even without audio): upward chevron + coil pulse
    if (telegraphingJump) {
      const pulse = 0.5 + 0.5 * Math.sin(state.time * 36);
      const chevronY = headY - 8 - pulse * 4;
      const cw = Math.max(5, w * 0.26);
      gfx
        .moveTo(drawCx - cw, chevronY + 5)
        .lineTo(drawCx, chevronY)
        .lineTo(drawCx + cw, chevronY + 5)
        .stroke({ color: 0xffd166, width: 2.5, alpha: 0.8 + pulse * 0.2 });
      gfx.ellipse(drawCx, shadowY + 1, w * (0.48 + pulse * 0.12), 2.5).stroke({
        color: 0xffd166,
        width: 1.5,
        alpha: 0.65,
      });
    }

    // Subtle windup indicator flash at muzzle right before firing (no health bars)
    if (t.windingUp || telegraphingJump || (t.jumpShotActive && !t.jumpShotFired)) {
      gfx.circle(muzzleX + dir * (armLen + gunLen), muzzleY, Math.max(2.5, w * 0.12)).fill({
        color: 0xffd166,
        alpha: t.jumpShotActive ? 0.95 : 0.75,
      });
    }

    // Crisp AI state indicators (?, !) and grenade-throw telegraph above head
    const indicatorActive = !staggered && t.indicator !== null && t.indicatorRemaining > 0;
    const aboutToThrowGrenade =
      !staggered &&
      t.specialWeapon === 'grenade' &&
      t.specialAmmo > 0 &&
      t.mode === 'chase' &&
      t.windingUp;
    if (aboutToThrowGrenade) {
      const pulse = 0.5 + 0.5 * Math.sin(state.time * 32);
      const gy = headY - (indicatorActive ? 26 : 12) - pulse * 2.5;
      const gr = Math.max(4.5, w * 0.15);
      gfx.circle(drawCx, gy, gr).fill(pulse > 0.5 ? 0xff8c42 : 0x6b8f4e);
      gfx.circle(drawCx, gy, gr).stroke({ color: 0x0b1020, width: 1.5 });
      gfx.circle(drawCx, gy - gr * 0.85, 2).fill(0xffd166);
    }
    if (indicatorActive) {
      const pop = Math.min(1, t.indicatorRemaining / 0.15);
      const indAlpha = Math.max(0.25, pop);
      const indY = headY - (telegraphingJump ? 22 : 12);
      drawAiIndicator(gfx, drawCx, indY, t.indicator!, indAlpha);
    }

    // Local red arrow (machine gun) and blue arrow (access card) above carrier in frame only
    const hasMachineGun = t.specialWeapon === 'machine_gun' && t.specialAmmo > 0;
    const hasCard = t.hasCard;
    if (hasMachineGun || hasCard) {
      const arrowY = feetY - h - (indicatorActive ? 26 : 10);
      drawCarrierArrows(gfx, cx, arrowY, state.time, hasMachineGun, hasCard);
    }

    // Discrete indicator above the terrorist eligible for a silent back takedown
    if (state.john.stealthTargetId === t.id) {
      const offsetY = (indicatorActive ? 26 : 10) + (hasMachineGun || hasCard ? 18 : 0);
      drawStealthIndicator(gfx, drawCx, headY - offsetY, state.time);
    }
  }
}

function drawStealthIndicator(gfx: Graphics, cx: number, cy: number, time: number) {
  const pulse = 0.78 + 0.22 * Math.sin(time * 10);
  const s = 6.5 * pulse;
  const pts = [cx, cy - s, cx + s, cy, cx, cy + s, cx - s, cy];
  gfx.poly(pts).fill({ color: 0x0b1020, alpha: 0.85 });
  gfx.poly(pts).stroke({ color: 0x5ef2c8, width: 2 });
  gfx.circle(cx, cy, 1.8).fill(0x5ef2c8);
}

function drawAiIndicator(
  gfx: Graphics,
  cx: number,
  cy: number,
  kind: TerroristIndicatorKind,
  alpha: number,
) {
  const color = kind === 'exclamation' ? 0xff5a36 : 0xffd166;
  const r = 8;
  gfx.circle(cx, cy, r).fill({ color: 0x0b1020, alpha: alpha * 0.85 });
  gfx.circle(cx, cy, r).stroke({ color, width: 1.8, alpha });

  if (kind === 'exclamation') {
    gfx.rect(cx - 1.3, cy - 5.2, 2.6, 6.2).fill({ color, alpha });
    gfx.rect(cx - 1.3, cy + 2.4, 2.6, 2.5).fill({ color, alpha });
  } else {
    // Crisp vector question mark
    gfx
      .arc(cx, cy - 2.3, 2.8, Math.PI, Math.PI * 0.15, false)
      .stroke({ color, width: 2, alpha });
    gfx.rect(cx - 1.1, cy - 0.1, 2.2, 2.4).fill({ color, alpha });
    gfx.rect(cx - 1.2, cy + 3.2, 2.4, 2.2).fill({ color, alpha });
  }
}

function drawCarrierArrow(
  gfx: Graphics,
  cx: number,
  tipY: number,
  time: number,
  color: number,
  phaseOffset: number = 0,
) {
  const bob = Math.sin(time * 7 + phaseOffset) * 3;
  const y = tipY + bob;
  gfx.poly([cx, y, cx - 6, y - 10, cx + 6, y - 10]).fill(color);
  gfx
    .poly([cx, y, cx - 6, y - 10, cx + 6, y - 10])
    .stroke({ color: 0x0b1020, width: 1.5 });
}

function drawCarrierArrows(
  gfx: Graphics,
  cx: number,
  tipY: number,
  time: number,
  hasMachineGun: boolean,
  hasCard: boolean,
) {
  if (hasMachineGun && hasCard) {
    drawCarrierArrow(gfx, cx - 8, tipY, time, 0xff3b4e, 0);
    drawCarrierArrow(gfx, cx + 8, tipY, time, 0x38bdf8, 1.2);
  } else if (hasMachineGun) {
    drawCarrierArrow(gfx, cx, tipY, time, 0xff3b4e, 0);
  } else if (hasCard) {
    drawCarrierArrow(gfx, cx, tipY, time, 0x38bdf8, 1.2);
  }
}

function drawGrenadesAndPreview(
  gfx: Graphics,
  state: SimState,
  params: SimParams,
  ppu: number,
  toScreenX: (x: number) => number,
  toScreenY: (y: number) => number,
) {
  // Dotted parabola preview while John holds fire to charge a grenade
  const { john } = state;
  if (john.alive && john.specialWeapon === 'grenade' && john.grenadeCharging) {
    const floor = state.building.floors[john.floorIndex];
    if (floor) {
      const muzzle = getMuzzlePosition(john, params);
      const vel = computeGrenadeVelocity(john.facing, john.grenadeChargePower, params);
      const pts = predictGrenadeTrajectory(
        muzzle.x,
        muzzle.y,
        vel.x,
        vel.y,
        floor,
        params,
        params.grenadeFuseSec,
        24,
      );
      for (let i = 1; i < pts.length; i += 1) {
        const alpha = Math.max(0.2, 0.9 - (i / pts.length) * 0.65);
        gfx.circle(toScreenX(pts[i].x), toScreenY(pts[i].y), i === pts.length - 1 ? 4.5 : 2.5).fill({
          color: i === pts.length - 1 ? 0xff8c42 : 0xffd166,
          alpha,
        });
      }
    }
  }

  // Live thrown grenades
  for (const g of state.grenades) {
    const gx = toScreenX(g.x);
    const gy = toScreenY(g.y);
    const r = Math.max(4.5, 0.01 * ppu);
    const blinkFast = g.fuseRemaining < 0.6 && Math.floor(state.time * 16) % 2 === 0;
    gfx.circle(gx, gy, r).fill(blinkFast ? 0xff4d5a : 0x6b8f4e);
    gfx.circle(gx, gy, r).stroke({ color: 0x0b1020, width: 1.5 });
    // Tiny fuse spark
    gfx.circle(gx, gy - r * 0.9, 2).fill(0xffd166);
  }
}

function drawGlassPatches(
  gfx: Graphics,
  state: SimState,
  _params: SimParams,
  viewW: number,
  viewH: number,
  ppu: number,
  toScreenX: (x: number) => number,
  toScreenY: (y: number) => number,
) {
  gfx.clear();
  const shardH = Math.max(6, 0.016 * ppu);
  for (const floor of state.building.floors) {
    const slabTopY = toScreenY(floor.baseY);
    if (slabTopY < -20 || slabTopY > viewH + 20) continue;
    for (const patch of floor.glassPatches) {
      const x0 = toScreenX(patch.x);
      const w = patch.width * ppu;
      if (x0 + w < 0 || x0 > viewW) continue;
      gfx.rect(x0, slabTopY - 4, w, 5).fill({ color: 0x9be7ff, alpha: 0.72 });
      const shardCount = Math.max(4, Math.floor(w / 10));
      const step = w / shardCount;
      for (let i = 0; i < shardCount; i += 1) {
        const sx = x0 + i * step + step * 0.15;
        const tipH = i % 2 === 0 ? shardH : shardH * 0.65;
        gfx
          .poly([sx, slabTopY - 2, sx + step * 0.45, slabTopY - tipH, sx + step * 0.85, slabTopY - 2])
          .fill({ color: i % 3 === 0 ? 0xe0f7ff : 0x7dd3fc, alpha: 0.9 });
      }
    }
  }
}

function drawFootprints(
  gfx: Graphics,
  state: SimState,
  ppu: number,
  toScreenX: (x: number) => number,
  toScreenY: (y: number) => number,
) {
  gfx.clear();
  const now = state.time;
  for (const fp of state.footprints) {
    const remaining = fp.expiresAt - now;
    if (remaining <= 0) continue;
    const alpha = Math.min(0.85, remaining / 1.5);
    const sx = toScreenX(fp.x);
    const sy = toScreenY(fp.y) - 1;
    gfx.ellipse(sx, sy, Math.max(3, 0.01 * ppu), 2).fill({ color: 0xc92a2a, alpha });
  }
}

function drawGroundItems(
  gfx: Graphics,
  state: SimState,
  ppu: number,
  toScreenX: (x: number) => number,
  toScreenY: (y: number) => number,
) {
  gfx.clear();
  const bob = Math.sin(state.time * 5) * 2.5;
  for (const item of state.groundItems) {
    const cx = toScreenX(item.x);
    const fy = toScreenY(item.y) - 6 + bob;
    const size = Math.max(10, 0.028 * ppu);
    if (item.lifetimeRemaining < 5 && Math.floor(state.time * 8) % 2 === 0) {
      continue; // Blink before 30 s expiration
    }
    if (item.kind === 'sneakers') {
      gfx.roundRect(cx - size * 0.65, fy - size * 0.5, size * 1.3, size * 0.7, 3).fill(0x56cfe1);
      gfx.roundRect(cx - size * 0.65, fy - size * 0.5, size * 1.3, size * 0.7, 3).stroke({
        color: 0xe0faff,
        width: 1.5,
      });
    } else if (item.kind === 'vest') {
      gfx.roundRect(cx - size * 0.55, fy - size * 0.85, size * 1.1, size * 1.05, 3).fill(0x4a6fa5);
      gfx.roundRect(cx - size * 0.55, fy - size * 0.85, size * 1.1, size * 1.05, 3).stroke({
        color: 0xb7d3ff,
        width: 1.5,
      });
    } else if (item.kind === 'card') {
      // Access card (never expires on ground) + local blue arrow
      gfx.roundRect(cx - size * 0.72, fy - size * 0.52, size * 1.44, size * 0.92, 3).fill(0x0284c7);
      gfx.roundRect(cx - size * 0.72, fy - size * 0.52, size * 1.44, size * 0.92, 3).stroke({
        color: 0xe0f2fe,
        width: 1.5,
      });
      gfx.rect(cx - size * 0.72, fy - size * 0.24, size * 1.44, size * 0.22).fill(0x0c4a6e);
      gfx.rect(cx - size * 0.48, fy + size * 0.08, size * 0.36, size * 0.2).fill(0xfacc15);
      drawCarrierArrow(gfx, cx, fy - size * 0.95, state.time, 0x38bdf8, 1.2);
    } else if (item.kind === 'machine_gun') {
      // Unique machine gun silhouette (never expires on ground) + local red arrow
      gfx.roundRect(cx - size * 0.95, fy - size * 0.55, size * 1.9, size * 0.5, 2).fill(0x3a4252);
      gfx.roundRect(cx - size * 0.95, fy - size * 0.55, size * 1.9, size * 0.5, 2).stroke({
        color: 0xffb703,
        width: 1.5,
      });
      gfx.rect(cx - size * 0.1, fy - size * 0.1, size * 0.3, size * 0.45).fill(0x232936);
      drawCarrierArrow(gfx, cx, fy - size * 0.95, state.time, 0xff3b4e, 0);
    } else {
      // Combat grenade
      const gr = size * 0.48;
      gfx.circle(cx, fy - gr * 0.7, gr).fill(0x6b8f4e);
      gfx.circle(cx, fy - gr * 0.7, gr).stroke({ color: 0xd8f3b5, width: 1.5 });
      gfx.rect(cx - 2, fy - gr * 1.85, 4, gr * 0.45).fill(0xc8d2e0);
    }
    // Durability pips above sneakers and vests (ammo is shown in HUD for weapons)
    if (item.kind === 'sneakers' || item.kind === 'vest') {
      const pipR = 2;
      const pipGap = 6;
      const startX = cx - ((item.maxDurability - 1) * pipGap) / 2;
      const pipY = fy - size * 1.05;
      for (let i = 0; i < item.maxDurability; i += 1) {
        gfx.circle(startX + i * pipGap, pipY, pipR).fill(
          i < item.durability ? (item.kind === 'sneakers' ? 0x9ef0ff : 0xcce0ff) : 0x263248,
        );
      }
    }
  }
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
  const johnColliderH = state.john.crouching
    ? params.johnHeight * params.crouchHeightFraction
    : params.johnHeight;
  const jx = toScreenX(state.john.x - params.johnWidth / 2);
  const jy = toScreenY(state.john.y + johnColliderH);
  gfx.rect(jx, jy, params.johnWidth * ppu, johnColliderH * ppu).stroke({
    color: 0x00ff9c,
    width: 1.5,
  });

  // Dev-only terrorist colliders and 90° / 0.75-screen-width vision cones
  const halfConeRad = ((params.terroristVisionConeDeg * 0.5) * Math.PI) / 180;
  const coneRadiusPx = params.terroristVisionRange * ppu;
  for (const t of state.terrorists) {
    if (!t.alive) continue;
    const terrColliderH = t.crouching
      ? params.johnHeight * params.crouchHeightFraction
      : params.johnHeight;
    const tx = toScreenX(t.x - params.johnWidth / 2);
    const ty = toScreenY(t.y + terrColliderH);
    gfx.rect(tx, ty, params.johnWidth * ppu, terrColliderH * ppu).stroke({
      color: t.mode === 'chase' ? 0xff4d5a : t.mode === 'investigate' ? 0xffd166 : 0x6ea8fe,
      width: 1.2,
    });
    const muzzle = getTerroristMuzzle(t, params);
    const mx = toScreenX(muzzle.x);
    const my = toScreenY(muzzle.y);
    const baseAngle = t.facing > 0 ? 0 : Math.PI;
    const coneColor = t.mode === 'chase' ? 0xff4d5a : 0xffd166;
    gfx
      .moveTo(mx, my)
      .lineTo(mx + Math.cos(baseAngle - halfConeRad) * coneRadiusPx, my + Math.sin(baseAngle - halfConeRad) * coneRadiusPx)
      .arc(mx, my, coneRadiusPx, baseAngle - halfConeRad, baseAngle + halfConeRad)
      .lineTo(mx, my)
      .fill({ color: coneColor, alpha: 0.1 });
    gfx
      .moveTo(mx, my)
      .lineTo(mx + Math.cos(baseAngle - halfConeRad) * coneRadiusPx, my + Math.sin(baseAngle - halfConeRad) * coneRadiusPx)
      .stroke({ color: coneColor, width: 1, alpha: 0.45 });
    gfx
      .moveTo(mx, my)
      .lineTo(mx + Math.cos(baseAngle + halfConeRad) * coneRadiusPx, my + Math.sin(baseAngle + halfConeRad) * coneRadiusPx)
      .stroke({ color: coneColor, width: 1, alpha: 0.45 });
  }

  // Camera center & lookahead line
  const camCenterPx = toScreenX(state.camera.x);
  gfx.moveTo(camCenterPx, 0).lineTo(camCenterPx, 3 * params.floorHeight * ppu).stroke({
    color: 0x5cc8ff,
    width: 1,
  });

  const aliveTerrorists = state.terrorists.filter((t) => t.alive).length;
  const posture = state.john.crouching ? 'crouch' : 'stand';
  text.text =
    `FPS ${debug.fps.toFixed(0)} | tick ${state.tick} | t ${state.time.toFixed(2)}s | T ${aliveTerrorists}/${state.terrorists.length}\n` +
    `A${state.john.floorIndex + 1} x ${state.john.x.toFixed(3)} y ${state.john.y.toFixed(3)} | ` +
    `${state.john.onStairId ?? (state.john.grounded ? state.john.standingOnId : 'air')} (${posture})\n` +
    `cam ${state.camera.x.toFixed(2)},${state.camera.y.toFixed(2)} (+${state.camera.lookAhead.toFixed(2)})`;
}
