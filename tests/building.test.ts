import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SIM_PARAMS,
  DUCT_DESTINATION_MAP,
  clampCameraY,
  createSimulation,
  deriveJumpKinematics,
  getStairAccessXAtFloor,
  stepSimulation,
} from '../src/sim/index.js';

function stepTicks(
  state: ReturnType<typeof createSimulation>,
  ticks: number,
  input: Parameters<typeof stepSimulation>[1],
) {
  for (let i = 0; i < ticks; i += 1) {
    stepSimulation(state, input, DEFAULT_SIM_PARAMS);
  }
}

describe('Prédio de cinco andares — arquitetura e acessos', () => {
  it('constrói cinco andares fixos de quatro larguras de tela com acessos separados', () => {
    const state = createSimulation(1);
    const { building } = state;

    expect(building.floorCount).toBe(5);
    expect(building.floors).toHaveLength(5);
    expect(building.floorWidth).toBe(4);
    expect(building.stairs).toHaveLength(2);

    const [leftStair, rightStair] = building.stairs;
    expect(leftStair.x).toBeLessThan(0.5);
    expect(rightStair.x).toBeGreaterThan(3.5);
    expect(leftStair.minX).toBeCloseTo(0.12, 6);
    expect(leftStair.maxX).toBeCloseTo(0.44, 6);
    expect(rightStair.minX).toBeCloseTo(3.56, 6);
    expect(rightStair.maxX).toBeCloseTo(3.88, 6);
    expect(leftStair.bottomFloor).toBe(0);
    expect(leftStair.topFloor).toBe(4);
    expect(rightStair.bottomFloor).toBe(0);
    expect(rightStair.topFloor).toBe(4);

    // 4 inclined zigzag flights per stair connecting consecutive floors symmetrically
    for (const stair of building.stairs) {
      expect(stair.flights).toHaveLength(4);
      for (let f = 0; f < stair.flights.length; f += 1) {
        const flight = stair.flights[f];
        expect(flight.fromFloor).toBe(f);
        expect(flight.toFloor).toBe(f + 1);
        expect(flight.startY).toBeCloseTo(f * DEFAULT_SIM_PARAMS.floorHeight, 6);
        expect(flight.endY).toBeCloseTo((f + 1) * DEFAULT_SIM_PARAMS.floorHeight, 6);
        expect(flight.startX).toBeGreaterThanOrEqual(stair.minX - 1e-6);
        expect(flight.startX).toBeLessThanOrEqual(stair.maxX + 1e-6);
        expect(flight.endX).toBeGreaterThanOrEqual(stair.minX - 1e-6);
        expect(flight.endX).toBeLessThanOrEqual(stair.maxX + 1e-6);
        // Each flight must be inclined (not vertical)
        expect(Math.abs(flight.endX - flight.startX)).toBeCloseTo(stair.maxX - stair.minX, 6);
        // Consecutive flights must alternate direction and connect directly
        if (f > 0) {
          const prev = stair.flights[f - 1];
          expect(flight.startX).toBeCloseTo(prev.endX, 6);
          expect((flight.endX - flight.startX) * (prev.endX - prev.startX)).toBeLessThan(0);
        }
      }
    }
    // Left and right stairs are mirror-symmetric across building center (x = 2.0)
    for (let f = 0; f < 4; f += 1) {
      expect(leftStair.flights[f].startX + rightStair.flights[f].startX).toBeCloseTo(4, 6);
      expect(leftStair.flights[f].endX + rightStair.flights[f].endX).toBeCloseTo(4, 6);
    }

    // Check alternating duct positions, central elevator, and separation on every floor
    for (let i = 0; i < building.floors.length; i += 1) {
      const floor = building.floors[i];
      expect(floor.width).toBe(4);
      expect(floor.baseY).toBeCloseTo(i * DEFAULT_SIM_PARAMS.floorHeight, 6);
      expect(floor.elevator.x).toBeCloseTo(2.0, 5);
      expect(floor.duct.targetFloorIndex).toBe(DUCT_DESTINATION_MAP[i]);

      if (i > 0) {
        expect(floor.duct.x).not.toBe(building.floors[i - 1].duct.x);
      }

      // Opposite-side exit
      expect((floor.duct.x - floor.elevator.x) * (floor.duct.exitX - floor.elevator.x)).toBeLessThan(0);

      // All accesses clearly separated
      const xs = [leftStair.x, rightStair.x, floor.elevator.x, floor.duct.x, floor.duct.exitX].sort(
        (a, b) => a - b,
      );
      for (let k = 1; k < xs.length; k += 1) {
        expect(xs[k] - xs[k - 1]).toBeGreaterThanOrEqual(DEFAULT_SIM_PARAMS.minAccessSeparation);
      }
    }
  });

  it('garante obstáculos superáveis com um salto e pontos de nascimento livres em todos os andares', () => {
    const state = createSimulation(2);
    const { apexHeight } = deriveJumpKinematics(DEFAULT_SIM_PARAMS);
    const halfW = DEFAULT_SIM_PARAMS.johnWidth / 2;

    for (const floor of state.building.floors) {
      expect(floor.obstacles.length).toBeGreaterThan(0);
      expect(floor.spawnPoints.length).toBeGreaterThan(0);

      for (const obs of floor.obstacles) {
        expect(obs.height).toBeLessThan(apexHeight);
        // Must not overlap stairs projection, elevator, or ducts
        for (const stair of state.building.stairs) {
          const overlapsStair = stair.maxX > obs.x && stair.minX < obs.x + obs.width;
          expect(overlapsStair).toBe(false);
        }
        const overlapsElev =
          floor.elevator.x + floor.elevator.width / 2 > obs.x &&
          floor.elevator.x - floor.elevator.width / 2 < obs.x + obs.width;
        expect(overlapsElev).toBe(false);

        const overlapsDuct =
          floor.duct.x + floor.duct.width / 2 > obs.x &&
          floor.duct.x - floor.duct.width / 2 < obs.x + obs.width;
        expect(overlapsDuct).toBe(false);
      }

      for (const sp of floor.spawnPoints) {
        for (const obs of floor.obstacles) {
          const overlapsObs = sp + halfW > obs.x && sp - halfW < obs.x + obs.width;
          expect(overlapsObs).toBe(false);
        }
        for (const stair of state.building.stairs) {
          const overlapsStair = sp + halfW > stair.minX && sp - halfW < stair.maxX;
          expect(overlapsStair).toBe(false);
        }
      }

      // Ensure clear patrol space between consecutive obstacles and walls
      const sorted = [...floor.obstacles].sort((a, b) => a.x - b.x);
      let cursor = 0;
      const minPatrolGap = DEFAULT_SIM_PARAMS.johnWidth * 3;
      let patrolSegments = 0;
      for (const obs of sorted) {
        const gap = obs.x - cursor;
        expect(gap).toBeGreaterThanOrEqual(minPatrolGap);
        patrolSegments += 1;
        cursor = obs.x + obs.width;
      }
      expect(floor.width - cursor).toBeGreaterThanOrEqual(minPatrolGap);
      expect(patrolSegments).toBeGreaterThan(0);

      // Exactly 3 well-spaced obstacles per standard floor: 1 desk, 1 wood crate, 1 metal crate
      expect(floor.obstacles).toHaveLength(3);
      const desks = floor.obstacles.filter((o) => o.kind === 'desk');
      const metalCrates = floor.obstacles.filter((o) => o.kind === 'metal_crate');
      const woodCrates = floor.obstacles.filter((o) => o.kind === 'crate');
      expect(desks).toHaveLength(1);
      expect(metalCrates).toHaveLength(1);
      expect(woodCrates).toHaveLength(1);
      for (const crate of woodCrates) {
        expect(crate.hp).toBe(DEFAULT_SIM_PARAMS.crateMaxHp);
        expect(crate.maxHp).toBe(DEFAULT_SIM_PARAMS.crateMaxHp);
      }
      expect(floor.glassPatches.length).toBeGreaterThanOrEqual(DEFAULT_SIM_PARAMS.glassMinPerFloor);
      expect(floor.glassPatches.length).toBeLessThanOrEqual(DEFAULT_SIM_PARAMS.glassMaxPerFloor);
    }
  });

  it('permite escolher o andar inicial via spawnFloor', () => {
    const state = createSimulation(3, { ...DEFAULT_SIM_PARAMS, spawnFloor: 3 });
    expect(state.john.floorIndex).toBe(3);
    expect(state.john.y).toBeCloseTo(3 * DEFAULT_SIM_PARAMS.floorHeight, 6);
    expect(state.john.grounded).toBe(true);
  });
});

describe('Prédio de cinco andares — escadas e limites', () => {
  it('engata apenas por W/S na entrada/saída do lance no andar atual (±0,08) e não auto-engata no corredor', () => {
    const state = createSimulation(15, {
      ...DEFAULT_SIM_PARAMS,
      spawnX: 0.28, // center of stairwell, NOT floor 0 entry (0.44)
      spawnFloor: 0,
      terroristCount: 0,
    });
    const leftStair = state.building.stairs[0];
    const entryFloor0 = getStairAccessXAtFloor(leftStair, 0)!;
    expect(entryFloor0).toBeCloseTo(0.44, 6);

    // Pressing W at center of stairwell (distance 0.16 > 0.08) must NOT attach
    stepTicks(state, 5, { moveX: 0, moveY: 1, jump: false });
    expect(state.john.onStairId).toBeNull();
    expect(state.john.y).toBeCloseTo(0, 6);

    // Pressing W at opposite end of stairwell (0.12) on floor 0 must NOT attach
    state.john.x = 0.12;
    stepTicks(state, 5, { moveX: 0, moveY: 1, jump: false });
    expect(state.john.onStairId).toBeNull();

    // Walking straight through the entry X without vertical input must NOT auto-attach
    state.john.x = 0.34;
    stepTicks(state, 30, { moveX: 1, moveY: 0, jump: false });
    expect(state.john.onStairId).toBeNull();
    expect(state.john.x).toBeGreaterThan(0.5);

    // Pressing W within ±0.08 of entryFloor0 (0.44) attaches and snaps to entryX
    state.john.x = entryFloor0 - 0.07;
    stepSimulation(state, { moveX: 0, moveY: 1, jump: false }, DEFAULT_SIM_PARAMS);
    expect(state.john.onStairId).toBe('stair-left');
    expect(state.john.x).toBeCloseTo(entryFloor0, 2);

    // On floor 1, entry is on the opposite side (0.12), so pressing S at 0.44 must NOT attach
    const stateF1 = createSimulation(16, {
      ...DEFAULT_SIM_PARAMS,
      spawnX: 0.44,
      spawnFloor: 1,
      terroristCount: 0,
    });
    stepTicks(stateF1, 5, { moveX: 0, moveY: -1, jump: false });
    expect(stateF1.john.onStairId).toBeNull();

    // At 0.12 on floor 1, pressing S attaches
    stateF1.john.x = 0.12;
    stepSimulation(stateF1, { moveX: 0, moveY: -1, jump: false }, DEFAULT_SIM_PARAMS);
    expect(stateF1.john.onStairId).toBe('stair-left');
  });

  it('sobe e desce os cinco andares em zigue-zague pelas duas escadas em cerca de 1,5 s por andar e ajusta facing', () => {
    for (const stairId of ['stair-left', 'stair-right'] as const) {
      const stairIdx = stairId === 'stair-left' ? 0 : 1;
      const startX = stairId === 'stair-left' ? 0.44 : 3.56;
      const state = createSimulation(10, {
        ...DEFAULT_SIM_PARAMS,
        spawnX: startX,
        spawnFloor: 0,
        terroristCount: 0,
      });
      const stair = state.building.stairs[stairIdx];
      expect(state.john.floorIndex).toBe(0);

      // Mid-flight 0 (45 ticks = 0.75 s): halfway between floor 0 and floor 1, and halfway in X
      stepTicks(state, 45, { moveX: 0, moveY: 1, jump: false });
      expect(state.john.y).toBeCloseTo(DEFAULT_SIM_PARAMS.floorHeight * 0.5, 2);
      expect(state.john.x).toBeCloseTo(stair.x, 2);
      // Left flight 0 goes left (-1), right flight 0 goes right (+1)
      expect(state.john.facing).toBe(stairId === 'stair-left' ? -1 : 1);

      // Complete flight 0 (total 90 ticks = 1.5 s)
      stepTicks(state, 45, { moveX: 0, moveY: 1, jump: false });
      expect(state.john.y).toBeCloseTo(DEFAULT_SIM_PARAMS.floorHeight, 2);
      expect(state.john.floorIndex).toBe(1);
      expect(state.john.x).toBeCloseTo(getStairAccessXAtFloor(stair, 1)!, 2);

      // Mid-flight 1 (next 45 ticks): facing reverses direction in zigzag
      stepTicks(state, 45, { moveX: 0, moveY: 1, jump: false });
      expect(state.john.facing).toBe(stairId === 'stair-left' ? 1 : -1);
      expect(state.john.x).toBeCloseTo(stair.x, 2);

      // Continue climbing up to floor 5 (index 4)
      stepTicks(state, 225, { moveX: 0, moveY: 1, jump: false });
      expect(state.john.floorIndex).toBe(4);
      expect(state.john.y).toBeCloseTo(4 * DEFAULT_SIM_PARAMS.floorHeight, 5);
      expect(state.john.x).toBeCloseTo(getStairAccessXAtFloor(stair, 4)!, 5);
      expect(state.john.grounded).toBe(true);
      expect(state.john.onStairId).toBeNull();

      // Upper limit: holding up at floor 5 does not exceed floor 5
      stepTicks(state, 60, { moveX: 0, moveY: 1, jump: false });
      expect(state.john.floorIndex).toBe(4);
      expect(state.john.y).toBeCloseTo(4 * DEFAULT_SIM_PARAMS.floorHeight, 5);

      // Climb all the way down to floor 1 (index 0); verify downward facing matches horizontal travel
      stepTicks(state, 45, { moveX: 0, moveY: -1, jump: false });
      expect(state.john.facing).toBe(stairId === 'stair-left' ? -1 : 1);
      stepTicks(state, 315, { moveX: 0, moveY: -1, jump: false });
      expect(state.john.floorIndex).toBe(0);
      expect(state.john.y).toBeCloseTo(0, 5);
      expect(state.john.x).toBeCloseTo(getStairAccessXAtFloor(stair, 0)!, 5);
      expect(state.john.grounded).toBe(true);
      expect(state.john.onStairId).toBeNull();

      // Lower limit: holding down at floor 1 does not go below floor 1
      stepTicks(state, 60, { moveX: 0, moveY: -1, jump: false });
      expect(state.john.floorIndex).toBe(0);
      expect(state.john.y).toBeCloseTo(0, 5);
    }
  });

  it('para no meio da escada, impede pulo/desengate lateral, não emite som e preserva facing sob mira ativa', () => {
    const state = createSimulation(11, {
      ...DEFAULT_SIM_PARAMS,
      spawnX: 0.44,
      spawnFloor: 0,
      terroristCount: 0,
    });

    // Climb halfway between floor 1 and floor 2 (45 ticks = 0.75 s)
    stepTicks(state, 45, { moveX: 0, moveY: 1, jump: false });
    const midY = state.john.y;
    const midX = state.john.x;
    expect(midY).toBeCloseTo(DEFAULT_SIM_PARAMS.floorHeight * 0.5, 2);
    expect(midX).toBeCloseTo(0.28, 2);
    expect(state.john.onStairId).toBe('stair-left');
    expect(state.john.facing).toBe(-1);
    expect(state.events).toHaveLength(0); // silent climb

    // Release vertical input, try to jump and detach sideways mid-flight, while turning left/right and firing horizontally
    stepTicks(state, 15, { moveX: 1, moveY: 0, jump: true });
    expect(state.john.y).toBeCloseTo(midY, 6);
    expect(state.john.x).toBeCloseTo(midX, 6);
    expect(state.john.onStairId).toBe('stair-left');
    expect(state.john.crouching).toBe(false);
    expect(state.john.facing).toBe(1);
    expect(state.events).toHaveLength(0);

    // Can also turn left and fire horizontally while stopped on the stair
    stepSimulation(state, { moveX: -1, moveY: 0, jump: false, fire: true }, DEFAULT_SIM_PARAMS);
    expect(state.john.facing).toBe(-1);
    expect(state.bullets).toHaveLength(1);
    expect(state.bullets[0].vy).toBe(0);

    // Align with floor 1 slab and detach easily with A/D (even with slight residual vertical input)
    stepTicks(state, 45, { moveX: 0, moveY: 1, jump: false });
    expect(state.john.y).toBeCloseTo(DEFAULT_SIM_PARAMS.floorHeight, 2);
    stepSimulation(state, { moveX: 1, moveY: 0, jump: false }, DEFAULT_SIM_PARAMS);
    expect(state.john.onStairId).toBeNull();
    expect(state.john.grounded).toBe(true);
    expect(state.john.floorIndex).toBe(1);
  });

  it('prioriza descer sobre agachar na entrada superior da escada e exige direção predominantemente vertical para engatar', () => {
    const state = createSimulation(26, {
      ...DEFAULT_SIM_PARAMS,
      spawnX: 0.12, // left stair entry on floor 1
      spawnFloor: 1,
      terroristCount: 0,
    });

    // Diagonal down-right input (not predominantly vertical) must NOT grab the stair
    stepSimulation(state, { moveX: 0.9, moveY: -0.5, jump: false }, DEFAULT_SIM_PARAMS);
    expect(state.john.onStairId).toBeNull();

    // Reposition at upper entry and press straight down: prioritizes descending over crouching!
    state.john.x = 0.12;
    stepSimulation(state, { moveX: 0, moveY: -1, jump: false }, DEFAULT_SIM_PARAMS);
    expect(state.john.onStairId).toBe('stair-left');
    expect(state.john.crouching).toBe(false);
  });

  it('permite que projéteis atravessem os degraus enquanto a laje entre andares permanece sólida', () => {
    const state = createSimulation(25, {
      ...DEFAULT_SIM_PARAMS,
      spawnX: 0.44,
      spawnFloor: 0,
      terroristCount: 0,
    });
    const H = DEFAULT_SIM_PARAMS.floorHeight;

    // Bullet traveling horizontally across the stair flight mid-height passes straight through
    state.bullets.push({
      id: state.nextBulletId++,
      ownerId: 'john',
      x: 0.48,
      y: H * 0.5,
      vx: -DEFAULT_SIM_PARAMS.bulletSpeed,
      vy: 0,
      remainingRange: 1.5,
      shotHeight: 'high',
    });
    stepTicks(state, 15, { moveX: 0, moveY: 0, jump: false });
    expect(state.bullets).toHaveLength(1);
    expect(state.bullets[0].x).toBeLessThan(0.12);

    // Bullet traveling up through the stairwell projection is absorbed by the solid floor 1 slab (no bounce)
    state.bullets = [
      {
        id: state.nextBulletId++,
        ownerId: 'john',
        x: 0.28,
        y: H * 0.7,
        vx: 0,
        vy: DEFAULT_SIM_PARAMS.bulletSpeed,
        remainingRange: 1.5,
        shotHeight: 'high',
      },
    ];
    stepTicks(state, 12, { moveX: 0, moveY: 0, jump: false });
    expect(state.bullets).toHaveLength(0);
  });

  it('impede mudar de andar por salto comum em qualquer andar', () => {
    for (let floor = 0; floor < 5; floor += 1) {
      const state = createSimulation(20 + floor, {
        ...DEFAULT_SIM_PARAMS,
        spawnX: 0.48,
        spawnFloor: floor,
      });
      const baseY = floor * DEFAULT_SIM_PARAMS.floorHeight;
      let maxY = baseY;

      for (let t = 0; t < 45; t += 1) {
        stepSimulation(state, { moveX: 0, moveY: 0, jump: t === 0 }, DEFAULT_SIM_PARAMS);
        maxY = Math.max(maxY, state.john.y);
      }

      expect(maxY).toBeLessThan(baseY + DEFAULT_SIM_PARAMS.floorHeight);
      expect(state.john.floorIndex).toBe(floor);
      expect(state.john.y).toBeCloseTo(baseY, 5);
      expect(state.john.grounded).toBe(true);
    }
  });

  it('impede subir de andar ao pular de cima de obstáculo encostando no teto', () => {
    const H = DEFAULT_SIM_PARAMS.floorHeight;
    const state = createSimulation(25, {
      ...DEFAULT_SIM_PARAMS,
      spawnX: 1.0,
      spawnFloor: 0,
      terroristCount: 0,
    });
    const obstacle = state.building.floors[0].obstacles[0];
    expect(obstacle).toBeDefined();

    // Place John standing on top of the obstacle
    const topY = obstacle.y + obstacle.height;
    state.john.x = obstacle.x + obstacle.width / 2;
    state.john.y = topY;
    state.john.grounded = true;
    state.john.standingOnId = obstacle.id;

    let maxY = topY;
    for (let t = 0; t < 60; t += 1) {
      stepSimulation(state, { moveX: 0, moveY: 0, jump: t === 0 }, DEFAULT_SIM_PARAMS);
      expect(state.john.floorIndex).toBe(0);
      maxY = Math.max(maxY, state.john.y);
    }

    // Confirm the jump actually reached past the floor midpoint / hit the ceiling clamp
    expect(maxY).toBeGreaterThan(H * 0.5);
    expect(maxY).toBeLessThanOrEqual(H - DEFAULT_SIM_PARAMS.johnHeight + 1e-6);
    expect(state.john.floorIndex).toBe(0);
    expect(state.john.y).toBeCloseTo(topY, 5);
    expect(state.john.grounded).toBe(true);
  });

  it('centraliza o andar atual na câmera de três andares quando possível e respeita limites', () => {
    const H = DEFAULT_SIM_PARAMS.floorHeight;
    expect(clampCameraY(0.5 * H, 5, H, 3)).toBeCloseTo(1.5 * H, 5);
    expect(clampCameraY(1.5 * H, 5, H, 3)).toBeCloseTo(1.5 * H, 5);
    expect(clampCameraY(2.5 * H, 5, H, 3)).toBeCloseTo(2.5 * H, 5);
    expect(clampCameraY(3.5 * H, 5, H, 3)).toBeCloseTo(3.5 * H, 5);
    expect(clampCameraY(4.5 * H, 5, H, 3)).toBeCloseTo(3.5 * H, 5);

    // Smooth vertical transition when climbing from floor 1 to floor 3
    const state = createSimulation(30, {
      ...DEFAULT_SIM_PARAMS,
      spawnX: 0.44,
      spawnFloor: 0,
      terroristCount: 0,
    });
    expect(state.camera.y).toBeCloseTo(1.5 * H, 5);

    stepTicks(state, 180, { moveX: 0, moveY: 1, jump: false });
    expect(state.john.floorIndex).toBe(2);
    expect(state.camera.y).toBeGreaterThan(1.5 * H);
    expect(state.camera.y).toBeLessThanOrEqual(2.5 * H + 1e-6);

    // After settling on floor 3, camera centers on floor 3
    stepTicks(state, 120, { moveX: 0, moveY: 0, jump: false });
    expect(state.camera.y).toBeCloseTo(2.5 * H, 2);
  });
});
