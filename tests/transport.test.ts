import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SIM_PARAMS,
  createSimulation,
  getContextualAction,
  isJohnProtected,
  stepSimulation,
  type PlayerInput,
} from '../src/sim/index.js';

function stepTicks(
  state: ReturnType<typeof createSimulation>,
  ticks: number,
  input: PlayerInput,
) {
  const allEvents = [];
  for (let i = 0; i < ticks; i += 1) {
    stepSimulation(state, input, DEFAULT_SIM_PARAMS);
    allEvents.push(...state.events);
  }
  return allEvents;
}

describe('Elevadores — interação estrita, tempos e proteção', () => {
  it('exige comando estritamente para cima para abrir o seletor do elevador e atualiza a ação contextual', () => {
    const state = createSimulation(1, {
      ...DEFAULT_SIM_PARAMS,
      spawnX: DEFAULT_SIM_PARAMS.elevatorX,
      spawnFloor: 0,
      terroristCount: 0,
    });

    // At elevator entrance, contextual action is 'elevator'
    expect(getContextualAction(state, DEFAULT_SIM_PARAMS)).toBe('elevator');
    expect(state.john.contextualAction).toBe('elevator');

    // Diagonal upward input must NOT trigger the elevator
    stepTicks(state, 3, { moveX: 0.6, moveY: 0.8, jump: false });
    expect(state.john.elevatorTrip).toBeNull();

    // Reposition back at elevator and send strict upward command
    state.john.x = DEFAULT_SIM_PARAMS.elevatorX;
    stepSimulation(state, { moveX: 0, moveY: 1, jump: false }, DEFAULT_SIM_PARAMS);
    expect(state.john.elevatorTrip).not.toBeNull();
    expect(state.john.elevatorTrip?.phase).toBe('selecting');
    expect(state.john.elevatorTrip?.fromFloor).toBe(0);

    // John remains vulnerable while choosing destination
    expect(isJohnProtected({ ...state.john, spawnProtectionRemaining: 0 })).toBe(false);

    // Selecting the same floor cancels cleanly with no cooldown
    stepSimulation(
      state,
      { moveX: 0, moveY: 0, jump: false, selectElevatorFloor: 0 },
      DEFAULT_SIM_PARAMS,
    );
    expect(state.john.elevatorTrip).toBeNull();
    expect(state.john.transportCooldownRemaining).toBe(0);
  });

  it('fecha em 0,5 s vulnerável, viaja em 0,5 s/andar protegido, sinaliza chegada com som e abre após 1 s', () => {
    const state = createSimulation(2, {
      ...DEFAULT_SIM_PARAMS,
      spawnX: DEFAULT_SIM_PARAMS.elevatorX,
      spawnFloor: 0,
      terroristCount: 0,
    });
    // Remove spawn protection so we strictly test elevator door protection
    state.john.spawnProtectionRemaining = 0;

    // Open selector & pick floor 4 (index 3 => 3 floors travel = 1.5 s)
    stepSimulation(state, { moveX: 0, moveY: 1, jump: false }, DEFAULT_SIM_PARAMS);
    expect(state.john.elevatorTrip?.phase).toBe('selecting');

    // Bullet hits John while selecting (vulnerable)
    state.bullets.push({
      id: state.nextBulletId++,
      ownerId: 'enemy',
      x: state.john.x - 0.05,
      y: state.john.y + 0.08,
      vx: DEFAULT_SIM_PARAMS.bulletSpeed,
      vy: 0,
      remainingRange: 1.5,
      bouncesRemaining: 0,
      hasReflected: false,
    });
    stepSimulation(
      state,
      { moveX: 0, moveY: 0, jump: false, selectElevatorFloor: 3 },
      DEFAULT_SIM_PARAMS,
    );
    expect(state.john.elevatorTrip?.phase).toBe('closing');
    expect(state.john.hp).toBe(2);
    expect(isJohnProtected(state.john)).toBe(false);

    // During closing (0.5 s = 30 ticks): vulnerable while doors are still closing (tick 29)
    stepTicks(state, 28, { moveX: 0, moveY: 0, jump: false });
    expect(state.john.elevatorTrip?.phase).toBe('closing');
    expect(isJohnProtected(state.john)).toBe(false);
    // Bullet hits John on tick 29 while doors are still closing
    state.bullets.push({
      id: state.nextBulletId++,
      ownerId: 'enemy',
      x: state.john.x - 0.02,
      y: state.john.y + 0.08,
      vx: DEFAULT_SIM_PARAMS.bulletSpeed,
      vy: 0,
      remainingRange: 1.5,
      bouncesRemaining: 0,
      hasReflected: false,
    });
    stepSimulation(state, { moveX: 0, moveY: 0, jump: false }, DEFAULT_SIM_PARAMS);
    expect(state.john.hp).toBe(1);
    expect(state.john.elevatorTrip?.phase).toBe('closing');

    // On tick 30 doors finish closing: transitions to traveling & becomes protected
    stepSimulation(state, { moveX: 0, moveY: 0, jump: false }, DEFAULT_SIM_PARAMS);
    expect(state.john.elevatorTrip?.phase).toBe('traveling');
    expect(isJohnProtected(state.john)).toBe(true);
    expect(state.elevatorDoors[0].openProgress).toBeGreaterThan(0);
    expect(state.elevatorDoors[3].openProgress).toBe(0);

    // Traveling 3 floors => 1.5 s (90 ticks). Bullet passing John does NOT hurt him.
    stepTicks(state, 45, { moveX: 0, moveY: 0, jump: false });
    expect(state.john.elevatorTrip?.phase).toBe('traveling');
    expect(isJohnProtected(state.john)).toBe(true);
    state.bullets.push({
      id: state.nextBulletId++,
      ownerId: 'enemy',
      x: state.john.x - 0.02,
      y: state.john.y + 0.08,
      vx: DEFAULT_SIM_PARAMS.bulletSpeed,
      vy: 0,
      remainingRange: 1.5,
      bouncesRemaining: 0,
      hasReflected: false,
    });
    const travelEvents = stepTicks(state, 45, { moveX: 0, moveY: 0, jump: false });
    expect(state.john.hp).toBe(1);
    expect(state.john.elevatorTrip?.phase).toBe('arriving');
    expect(state.john.floorIndex).toBe(3);
    expect(state.john.y).toBeCloseTo(3 * DEFAULT_SIM_PARAMS.floorHeight, 5);
    expect(travelEvents.some((e) => e.type === 'elevator_arrived' && e.floorIndex === 3)).toBe(true);
    expect(
      travelEvents.some((e) => e.type === 'noise' && e.source === 'elevator' && e.floorIndex === 3),
    ).toBe(true);
    expect(state.elevatorDoors[3].arrivalSignalRemaining).toBeGreaterThan(0);

    // During 1.0 s wait before opening (60 ticks), doors stay closed and John stays protected
    stepTicks(state, 59, { moveX: 0, moveY: 0, jump: false });
    expect(state.john.elevatorTrip?.phase).toBe('arriving');
    expect(isJohnProtected(state.john)).toBe(true);
    expect(state.elevatorDoors[3].openProgress).toBe(0);

    // 60th tick starts opening: vulnerability returns immediately and 2.0 s cooldown begins
    const openEvents = stepTicks(state, 1, { moveX: 0, moveY: 0, jump: false });
    expect(openEvents.some((e) => e.type === 'elevator_opened' && e.floorIndex === 3)).toBe(true);
    expect(state.john.elevatorTrip).toBeNull();
    expect(isJohnProtected(state.john)).toBe(false);
    expect(state.john.transportCooldownRemaining).toBeCloseTo(2.0, 4);

    // Immediately after exiting elevator, both elevator and duct are blocked while stairs remain available
    const floor4 = state.building.floors[3];
    stepSimulation(state, { moveX: 0, moveY: 1, jump: false }, DEFAULT_SIM_PARAMS);
    expect(state.john.elevatorTrip).toBeNull();
    state.john.x = floor4.duct.x;
    stepSimulation(state, { moveX: 0, moveY: 1, jump: false }, DEFAULT_SIM_PARAMS);
    expect(state.john.ductTrip).toBeNull();
    const rightStair = state.building.stairs[1];
    state.john.x = rightStair.flights.find((f) => f.fromFloor === 3)!.startX;
    expect(getContextualAction(state, DEFAULT_SIM_PARAMS)).toBe('stair');
  });
});

describe('Dutos — entrada instantânea, rotas fixas, aviso e bloqueio de 2 s', () => {
  it('entra instantaneamente, impede ataque por 1,5 s, avisa nos últimos 0,5 s e sai pelo teto no lado oposto', () => {
    const state = createSimulation(3, {
      ...DEFAULT_SIM_PARAMS,
      spawnX: DEFAULT_SIM_PARAMS.ductLeftX,
      spawnFloor: 0,
      terroristCount: 0,
    });
    state.john.spawnProtectionRemaining = 0;

    expect(getContextualAction(state, DEFAULT_SIM_PARAMS)).toBe('duct');

    // Strict upward triggers instant entry
    stepSimulation(state, { moveX: 0, moveY: 1, jump: false }, DEFAULT_SIM_PARAMS);
    expect(state.john.ductTrip).not.toBeNull();
    expect(state.john.ductTrip?.fromFloor).toBe(0);
    expect(state.john.ductTrip?.targetFloor).toBe(2);
    expect(state.john.ductTrip?.warningActive).toBe(false);
    expect(isJohnProtected(state.john)).toBe(true);
    expect(state.events.some((e) => e.type === 'duct_enter')).toBe(true);

    // Attempting to attack during travel must not fire bullets
    const firstSecondEvents = stepTicks(state, 59, {
      moveX: 0,
      moveY: 0,
      jump: false,
      aimActive: true,
      aimAngle: 0,
      fire: true,
    });
    expect(state.bullets).toHaveLength(0);
    expect(firstSecondEvents.some((e) => e.type === 'shot')).toBe(false);
    expect(state.john.ductTrip?.warningActive).toBe(false);

    // Entering the final 0.5 s activates the grate/dust warning on destination floor
    stepSimulation(state, { moveX: 0, moveY: 0, jump: false }, DEFAULT_SIM_PARAMS);
    expect(state.john.ductTrip?.warningActive).toBe(true);
    expect(state.events.some((e) => e.type === 'duct_warning' && e.floorIndex === 2)).toBe(true);

    // Finish remaining 0.5 s (30 ticks) — exits from the ceiling vent on the opposite side
    const exitEvents = stepTicks(state, 30, { moveX: 0, moveY: 0, jump: false });
    expect(state.john.ductTrip).toBeNull();
    expect(state.john.floorIndex).toBe(2);
    expect(state.john.x).toBeCloseTo(state.building.floors[0].duct.exitX, 5);
    expect(state.john.y).toBeGreaterThan(2 * DEFAULT_SIM_PARAMS.floorHeight);
    expect(state.john.grounded).toBe(false);
    expect(isJohnProtected(state.john)).toBe(false);
    expect(state.john.transportCooldownRemaining).toBeCloseTo(2.0, 4);
    expect(exitEvents.some((e) => e.type === 'duct_exit' && e.floorIndex === 2)).toBe(true);
    expect(
      exitEvents.some((e) => e.type === 'noise' && e.source === 'duct' && e.floorIndex === 2),
    ).toBe(true);

    // Lands cleanly on the destination floor slab
    stepTicks(state, 30, { moveX: 0, moveY: 0, jump: false });
    expect(state.john.y).toBeCloseTo(2 * DEFAULT_SIM_PARAMS.floorHeight, 5);
    expect(state.john.grounded).toBe(true);
  });

  it('valida todas as rotas fixas de duto: 1→3, 2→5, 3→1, 4→2 e 5→4', () => {
    const routes: Array<[number, number]> = [
      [0, 2],
      [1, 4],
      [2, 0],
      [3, 1],
      [4, 3],
    ];

    for (const [fromFloor, expectedTarget] of routes) {
      const state = createSimulation(10 + fromFloor, {
        ...DEFAULT_SIM_PARAMS,
        spawnFloor: fromFloor,
        terroristCount: 0,
      });
      const floor = state.building.floors[fromFloor];
      state.john.x = floor.duct.x;
      state.john.spawnProtectionRemaining = 0;

      stepSimulation(state, { moveX: 0, moveY: 1, jump: false }, DEFAULT_SIM_PARAMS);
      expect(state.john.ductTrip?.targetFloor).toBe(expectedTarget);

      stepTicks(state, 90, { moveX: 0, moveY: 0, jump: false });
      expect(state.john.floorIndex).toBe(expectedTarget);
      expect(state.john.x).toBeCloseTo(floor.duct.exitX, 5);
      // Exit is always on the opposite side of the central elevator
      expect((floor.duct.x - floor.elevator.x) * (state.john.x - floor.elevator.x)).toBeLessThan(0);
    }
  });

  it('bloqueia elevador e duto por 2 s após sair, mantendo escadas disponíveis', () => {
    const state = createSimulation(20, {
      ...DEFAULT_SIM_PARAMS,
      spawnX: DEFAULT_SIM_PARAMS.ductLeftX,
      spawnFloor: 0,
      terroristCount: 0,
    });
    state.john.spawnProtectionRemaining = 0;

    // Exit duct onto floor 3 (index 2) and wait for landing
    stepSimulation(state, { moveX: 0, moveY: 1, jump: false }, DEFAULT_SIM_PARAMS);
    stepTicks(state, 90, { moveX: 0, moveY: 0, jump: false });
    expect(state.john.transportCooldownRemaining).toBeCloseTo(2.0, 4);
    const floor3 = state.building.floors[2];
    state.john.y = floor3.baseY;
    state.john.grounded = true;
    state.john.standingOnId = 'floor';

    // At floor 3's elevator during cooldown, cannot enter elevator
    state.john.x = floor3.elevator.x;
    stepSimulation(state, { moveX: 0, moveY: 1, jump: false }, DEFAULT_SIM_PARAMS);
    expect(state.john.elevatorTrip).toBeNull();
    expect(getContextualAction(state, DEFAULT_SIM_PARAMS)).toBeNull();

    // At floor 3's duct during cooldown, cannot enter duct
    state.john.x = floor3.duct.x;
    stepSimulation(state, { moveX: 0, moveY: 1, jump: false }, DEFAULT_SIM_PARAMS);
    expect(state.john.ductTrip).toBeNull();
    expect(getContextualAction(state, DEFAULT_SIM_PARAMS)).toBeNull();

    // Stairs remain immediately available during cooldown
    const leftStair = state.building.stairs[0];
    const stairX = leftStair.flights.find((f) => f.fromFloor === 2)!.startX;
    state.john.x = stairX;
    expect(getContextualAction(state, DEFAULT_SIM_PARAMS)).toBe('stair');
    stepSimulation(state, { moveX: 0, moveY: 1, jump: false }, DEFAULT_SIM_PARAMS);
    expect(state.john.onStairId).toBe('stair-left');

    // After 2.0 s cooldown expires, elevator & duct become usable again
    stepTicks(state, 120, { moveX: 0, moveY: 0, jump: false });
    expect(state.john.transportCooldownRemaining).toBe(0);
    state.john.onStairId = null;
    state.john.y = floor3.baseY;
    state.john.floorIndex = 2;
    state.john.x = floor3.elevator.x;
    expect(getContextualAction(state, DEFAULT_SIM_PARAMS)).toBe('elevator');
  });
});
