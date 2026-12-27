import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SIM_PARAMS,
  DUCT_DESTINATION_MAP,
  clampCameraY,
  createSimulation,
  deriveJumpKinematics,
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
    expect(leftStair.bottomFloor).toBe(0);
    expect(leftStair.topFloor).toBe(4);
    expect(rightStair.bottomFloor).toBe(0);
    expect(rightStair.topFloor).toBe(4);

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
        // Must not overlap stairs, elevator, or ducts
        for (const stair of state.building.stairs) {
          const overlapsStair = stair.x + 0.08 > obs.x && stair.x - 0.08 < obs.x + obs.width;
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
  it('sobe e desce os cinco andares pelas duas escadas em cerca de 1,5 s por andar', () => {
    for (const stairId of ['stair-left', 'stair-right'] as const) {
      const startX = stairId === 'stair-left' ? DEFAULT_SIM_PARAMS.stairLeftX : DEFAULT_SIM_PARAMS.stairRightX;
      const state = createSimulation(10, {
        ...DEFAULT_SIM_PARAMS,
        spawnX: startX,
        spawnFloor: 0,
        terroristCount: 0,
      });
      expect(state.john.floorIndex).toBe(0);

      // Measure climbing 1 floor upward (90 ticks = 1.5 s)
      stepTicks(state, 90, { moveX: 0, moveY: 1, jump: false });
      expect(state.john.y).toBeCloseTo(DEFAULT_SIM_PARAMS.floorHeight, 2);
      expect(state.john.floorIndex).toBe(1);

      // Continue climbing up to floor 5 (index 4)
      stepTicks(state, 270, { moveX: 0, moveY: 1, jump: false });
      expect(state.john.floorIndex).toBe(4);
      expect(state.john.y).toBeCloseTo(4 * DEFAULT_SIM_PARAMS.floorHeight, 5);
      expect(state.john.grounded).toBe(true);
      expect(state.john.onStairId).toBeNull();

      // Upper limit: holding up at floor 5 does not exceed floor 5
      stepTicks(state, 60, { moveX: 0, moveY: 1, jump: false });
      expect(state.john.floorIndex).toBe(4);
      expect(state.john.y).toBeCloseTo(4 * DEFAULT_SIM_PARAMS.floorHeight, 5);

      // Climb all the way down to floor 1 (index 0)
      stepTicks(state, 360, { moveX: 0, moveY: -1, jump: false });
      expect(state.john.floorIndex).toBe(0);
      expect(state.john.y).toBeCloseTo(0, 5);
      expect(state.john.grounded).toBe(true);
      expect(state.john.onStairId).toBeNull();

      // Lower limit: holding down at floor 1 does not go below floor 1
      stepTicks(state, 60, { moveX: 0, moveY: -1, jump: false });
      expect(state.john.floorIndex).toBe(0);
      expect(state.john.y).toBeCloseTo(0, 5);
    }
  });

  it('para no meio da escada, impede pulo, não emite som e mantém mira disponível', () => {
    const state = createSimulation(11, {
      ...DEFAULT_SIM_PARAMS,
      spawnX: DEFAULT_SIM_PARAMS.stairLeftX,
      spawnFloor: 0,
    });

    // Climb halfway between floor 1 and floor 2 (45 ticks = 0.75 s)
    stepTicks(state, 45, { moveX: 0, moveY: 1, jump: false });
    const midY = state.john.y;
    expect(midY).toBeCloseTo(DEFAULT_SIM_PARAMS.floorHeight * 0.5, 2);
    expect(state.john.onStairId).toBe('stair-left');
    expect(state.events).toHaveLength(0); // silent climb

    // Release vertical input, try to jump, and aim manually
    stepTicks(state, 30, {
      moveX: 0,
      moveY: 0,
      jump: true,
      aimActive: true,
      aimAngle: Math.PI / 4,
    });
    expect(state.john.y).toBeCloseTo(midY, 6);
    expect(state.john.onStairId).toBe('stair-left');
    expect(state.john.aiming).toBe(true);
    expect(state.john.aimAngle).toBeCloseTo(Math.PI / 4, 5);
    expect(state.events).toHaveLength(0);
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
      spawnX: DEFAULT_SIM_PARAMS.stairLeftX,
      spawnFloor: 0,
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
