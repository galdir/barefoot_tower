import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SIM_PARAMS,
  advanceSurvivalTime,
  countCardsInWorld,
  createSimulation,
  dropEquipmentItem,
  dropTerroristEquipment,
  emitNoise,
  stepSimulation,
  type PlayerInput,
} from '../src/sim/index.js';

const NEUTRAL: PlayerInput = { moveX: 0, moveY: 0, jump: false };

function stepTicks(
  state: ReturnType<typeof createSimulation>,
  ticks: number,
  input: PlayerInput = NEUTRAL,
) {
  const allEvents = [];
  for (let i = 0; i < ticks; i += 1) {
    stepSimulation(state, input, DEFAULT_SIM_PARAMS);
    allEvents.push(...state.events);
  }
  return allEvents;
}

describe('Cartões — distribuição inicial, conservação e coleta', () => {
  it('sorteia exatamente 3 cartões em 3 andares diferentes excluindo o portador da metralhadora', () => {
    for (let seed = 1; seed <= 30; seed += 1) {
      const state = createSimulation(seed, DEFAULT_SIM_PARAMS);
      const carriers = state.terrorists.filter((t) => t.hasCard);
      expect(carriers).toHaveLength(3);
      expect(countCardsInWorld(state)).toBe(3);

      const distinctFloors = new Set(carriers.map((t) => t.floorIndex));
      expect(distinctFloors.size).toBe(3);

      for (const c of carriers) {
        expect(c.specialWeapon).not.toBe('machine_gun');
      }
    }
  });

  it('conserva exatamente 3 cartões após mortes, quedas sem expiração e reposição de terroristas', () => {
    const state = createSimulation(42, DEFAULT_SIM_PARAMS);
    expect(countCardsInWorld(state)).toBe(3);

    // Kill all 3 card carriers and verify cards drop on the ground
    const carriers = state.terrorists.filter((t) => t.hasCard);
    for (const c of carriers) {
      c.alive = false;
      c.deathX = c.x;
      c.deathY = c.y;
      c.respawnRemaining = DEFAULT_SIM_PARAMS.terroristRespawnDelaySec;
      dropTerroristEquipment(state, c, DEFAULT_SIM_PARAMS);
    }

    expect(state.groundItems.filter((i) => i.kind === 'card')).toHaveLength(3);
    expect(countCardsInWorld(state)).toBe(3);

    // Advance well past 30 s ground equipment expiration and 5 s terrorist respawn
    stepTicks(state, 35 * 60);

    // Cards must NOT expire and respawns must NOT create extra cards
    expect(state.groundItems.filter((i) => i.kind === 'card')).toHaveLength(3);
    expect(state.terrorists.filter((t) => t.hasCard)).toHaveLength(0);
    expect(countCardsInWorld(state)).toBe(3);
  });

  it('coleta automaticamente no máximo 1 cartão, cancela proteção ao nascer e deixa o cartão ao morrer', () => {
    const state = createSimulation(7, {
      ...DEFAULT_SIM_PARAMS,
      terroristCount: 0,
      spawnFloor: 0,
      spawnX: 1.0,
    });
    expect(state.john.spawnProtectionRemaining).toBeGreaterThan(0);

    // Drop two cards right next to John
    dropEquipmentItem(state, 'card', 0, 1.0, 1, DEFAULT_SIM_PARAMS);
    dropEquipmentItem(state, 'card', 0, 1.02, 1, DEFAULT_SIM_PARAMS);

    const events = stepTicks(state, 1);
    expect(state.john.hasCard).toBe(true);
    expect(state.john.spawnProtectionRemaining).toBe(0);
    expect(state.cardsCollected).toBe(1);
    expect(events.some((e) => e.type === 'card_pickup')).toBe(true);
    // Second card MUST remain on the ground
    expect(state.groundItems.filter((i) => i.kind === 'card')).toHaveLength(1);

    // Kill John with a lethal bullet; card must drop in an accessible point
    state.john.hp = 1;
    state.bullets.push({
      id: state.nextBulletId++,
      ownerId: 'enemy',
      x: state.john.x - 0.02,
      y: state.john.y + 0.08,
      vx: DEFAULT_SIM_PARAMS.bulletSpeed,
      vy: 0,
      remainingRange: 1.5,
      shotHeight: 'high',
    });
    stepTicks(state, 1);
    expect(state.john.alive).toBe(false);
    expect(state.john.hasCard).toBe(false);
    expect(state.groundItems.filter((i) => i.kind === 'card')).toHaveLength(2);

    // Recover card after respawn (check immediately after respawn if not spawned directly on top)
    const dropped = state.groundItems.find((i) => i.kind === 'card')!;
    stepTicks(state, 3 * 60 + 2);
    expect(state.john.alive).toBe(true);
    expect(countCardsInWorld(state)).toBe(2);

    if (!state.john.hasCard) {
      state.john.floorIndex = dropped.floorIndex;
      state.john.x = dropped.x;
      state.john.y = dropped.y;
      stepTicks(state, 1);
    }
    expect(state.john.hasCard).toBe(true);
    expect(state.groundItems.filter((i) => i.kind === 'card')).toHaveLength(1);
  });

  it('em morte simultânea com coleta no mesmo passo, John morto não coleta o cartão', () => {
    const state = createSimulation(9, {
      ...DEFAULT_SIM_PARAMS,
      terroristCount: 0,
      spawnFloor: 0,
      spawnX: 1.2,
    });
    state.john.spawnProtectionRemaining = 0;
    state.john.hp = 1;
    dropEquipmentItem(state, 'card', 0, 1.2, 1, DEFAULT_SIM_PARAMS);

    // Bullet kills John on the exact tick he stands on top of the card
    state.bullets.push({
      id: state.nextBulletId++,
      ownerId: 'enemy',
      x: state.john.x - 0.01,
      y: state.john.y + 0.08,
      vx: DEFAULT_SIM_PARAMS.bulletSpeed,
      vy: 0,
      remainingRange: 1.5,
      shotHeight: 'high',
    });

    stepTicks(state, 1);
    expect(state.john.alive).toBe(false);
    expect(state.john.hasCard).toBe(false);
    expect(state.groundItems.filter((i) => i.kind === 'card')).toHaveLength(1);
  });
});

describe('Classificação — corte às 4:00, trânsito e extração antecipada', () => {
  it('congela às 4:00 antes de danos simultâneos, descarta projéteis, consome cartão e restaura vida', () => {
    const state = createSimulation(11, {
      ...DEFAULT_SIM_PARAMS,
      terroristCount: 0,
      spawnFloor: 0,
      spawnX: 1.5,
      initialSneakers: 2,
      initialVest: 1,
    });
    state.john.hasCard = true;
    state.john.hp = 1;
    state.john.specialWeapon = 'machine_gun';
    state.john.specialAmmo = 18;
    state.john.spawnProtectionRemaining = 0;

    // Queue a lethal bullet and advance to exact 4:00 cutoff
    state.bullets.push({
      id: state.nextBulletId++,
      ownerId: 'enemy',
      x: state.john.x - 0.01,
      y: state.john.y + 0.08,
      vx: DEFAULT_SIM_PARAMS.bulletSpeed,
      vy: 0,
      remainingRange: 1.5,
      shotHeight: 'high',
    });
    state.grenades.push({
      id: state.nextGrenadeId++,
      ownerId: 'enemy',
      floorIndex: 0,
      x: state.john.x,
      y: state.john.y + 0.05,
      vx: 0,
      vy: 0,
      fuseRemaining: 0.01,
    });
    advanceSurvivalTime(state, 240, DEFAULT_SIM_PARAMS);

    stepTicks(state, 1);
    expect(state.phase).toBe('classification');
    expect(state.survivalEndReason).toBe('time_limit');
    expect(state.classificationRemaining).toBeCloseTo(10, 4);
    expect(state.bullets).toHaveLength(0);
    expect(state.grenades).toHaveLength(0);
    // Card consumed and HP restored; equipment preserved for ticket 10
    expect(state.john.hasCard).toBe(false);
    expect(state.john.hp).toBe(state.john.maxHp);
    expect(state.finalistLaunch).toEqual({
      hp: 3,
      maxHp: 3,
      specialWeapon: 'machine_gun',
      specialAmmo: 18,
      sneakers: 2,
      vest: 1,
    });

    // After 10 s transition completes automatically, exposes race_ready
    stepTicks(state, 10 * 60 - 1);
    expect(state.phase).toBe('classification');
    stepTicks(state, 1);
    expect(state.phase).toBe('race_ready');
    expect(state.events.some((e) => e.type === 'race_ready')).toBe(true);
  });

  it('classifica John vivo com cartão em escada, elevador ou duto às 4:00', () => {
    const cases: Array<'stair' | 'elevator' | 'duct'> = ['stair', 'elevator', 'duct'];
    for (const mode of cases) {
      const state = createSimulation(15, {
        ...DEFAULT_SIM_PARAMS,
        terroristCount: 0,
        spawnFloor: 0,
      });
      state.john.hasCard = true;
      if (mode === 'stair') {
        state.john.onStairId = state.building.stairs[0].id;
        state.john.y = DEFAULT_SIM_PARAMS.floorHeight * 0.5;
      } else if (mode === 'elevator') {
        state.john.elevatorTrip = {
          phase: 'traveling',
          fromFloor: 0,
          targetFloor: 3,
          x: DEFAULT_SIM_PARAMS.elevatorX,
          phaseRemaining: 0.8,
          phaseDuration: 1.5,
        };
      } else {
        state.john.ductTrip = {
          fromFloor: 0,
          targetFloor: 2,
          exitX: DEFAULT_SIM_PARAMS.ductRightX,
          remaining: 0.8,
          duration: 1.5,
          warningActive: false,
        };
      }
      advanceSurvivalTime(state, 240, DEFAULT_SIM_PARAMS);
      stepTicks(state, 1);

      expect(state.phase).toBe('classification');
      expect(state.john.onStairId).toBeNull();
      expect(state.john.elevatorTrip).toBeNull();
      expect(state.john.ductTrip).toBeNull();
      expect(state.john.hasCard).toBe(false);
      expect(state.john.x).toBeCloseTo(DEFAULT_SIM_PARAMS.elevatorX, 5);
    }
  });

  it('elimina imediatamente às 4:00 se John estiver sem cartão ou morto em renascimento', () => {
    const noCard = createSimulation(21, { ...DEFAULT_SIM_PARAMS, terroristCount: 0 });
    advanceSurvivalTime(noCard, 240, DEFAULT_SIM_PARAMS);
    stepTicks(noCard, 1);
    expect(noCard.phase).toBe('eliminated_no_card');
    expect(noCard.events.some((e) => e.type === 'eliminated_no_card' && e.cause === 'no_card')).toBe(true);

    const dead = createSimulation(22, { ...DEFAULT_SIM_PARAMS, terroristCount: 0 });
    dead.john.alive = false;
    dead.john.hasCard = true;
    dead.john.respawnRemaining = 1.5;
    advanceSurvivalTime(dead, 240, DEFAULT_SIM_PARAMS);
    stepTicks(dead, 1);
    expect(dead.phase).toBe('eliminated_no_card');
    expect(dead.events.some((e) => e.type === 'eliminated_no_card' && e.cause === 'dead')).toBe(true);
  });

  it('extração antecipada TELHADO no elevador funciona apenas quando John carrega cartão', () => {
    // Without card: ignored
    const withoutCard = createSimulation(31, {
      ...DEFAULT_SIM_PARAMS,
      terroristCount: 0,
      spawnFloor: 0,
      spawnX: DEFAULT_SIM_PARAMS.elevatorX,
    });
    stepTicks(withoutCard, 1, { moveX: 0, moveY: 1, jump: false });
    expect(withoutCard.john.elevatorTrip?.phase).toBe('selecting');
    stepTicks(withoutCard, 1, { moveX: 0, moveY: 0, jump: false, selectRoofExtraction: true });
    expect(withoutCard.phase).toBe('survival');
    expect(withoutCard.john.elevatorTrip?.phase).toBe('selecting');

    // With card: immediately starts classification before 4:00
    const withCard = createSimulation(32, {
      ...DEFAULT_SIM_PARAMS,
      terroristCount: 0,
      spawnFloor: 0,
      spawnX: DEFAULT_SIM_PARAMS.elevatorX,
    });
    withCard.john.hasCard = true;
    withCard.john.hp = 2;
    stepTicks(withCard, 1, { moveX: 0, moveY: 1, jump: false });
    expect(withCard.john.elevatorTrip?.phase).toBe('selecting');
    stepTicks(withCard, 1, { moveX: 0, moveY: 0, jump: false, selectRoofExtraction: true });
    expect(withCard.phase).toBe('classification');
    expect(withCard.survivalEndReason).toBe('early_extraction');
    expect(withCard.time).toBeLessThan(240);
    expect(withCard.john.hasCard).toBe(false);
    expect(withCard.john.hp).toBe(withCard.john.maxHp);
    expect(withCard.classificationRemaining).toBeCloseTo(10, 4);
  });
});

describe('Áudio dos transportes — alcance e isolamento por andar', () => {
  it('elevador (1,0 tela) e duto (0,5 tela) alertam apenas patrulhas dentro do alcance no mesmo andar', () => {
    const state = createSimulation(50, {
      ...DEFAULT_SIM_PARAMS,
      terroristCount: 3,
      spawnFloor: 4, // keep John away from floor 0 so vision never interferes
    });
    const [tInRange, tOutRange, tOtherFloor] = state.terrorists;
    const f0 = state.building.floors[0];
    const f1 = state.building.floors[1];

    // Setup elevator noise at x = 2.0 on floor 0 (hearingRangeElevator = 1.0)
    Object.assign(tInRange, { floorIndex: 0, x: 2.8, y: f0.baseY, facing: 1, pauseRemaining: 10, mode: 'patrol', indicator: null, indicatorRemaining: 0 });
    Object.assign(tOutRange, { floorIndex: 0, x: 3.3, y: f0.baseY, facing: 1, pauseRemaining: 10, mode: 'patrol', indicator: null, indicatorRemaining: 0 });
    Object.assign(tOtherFloor, { floorIndex: 1, x: 2.1, y: f1.baseY, facing: 1, pauseRemaining: 10, mode: 'patrol', indicator: null, indicatorRemaining: 0 });

    emitNoise(state, 'elevator', 0, 2.0);
    stepTicks(state, 1);

    expect(tInRange.facing).toBe(-1);
    expect(tInRange.indicator).toBe('question');
    expect(tOutRange.facing).toBe(1);
    expect(tOutRange.indicator).toBeNull();
    expect(tOtherFloor.facing).toBe(1);
    expect(tOtherFloor.indicator).toBeNull();

    // Reset and verify duct noise at x = 2.0 on floor 0 (hearingRangeDuct = 0.5)
    Object.assign(tInRange, { x: 2.45, facing: 1, indicator: null, indicatorRemaining: 0 });
    Object.assign(tOutRange, { x: 2.6, facing: 1, indicator: null, indicatorRemaining: 0 });
    Object.assign(tOtherFloor, { x: 2.05, facing: 1, indicator: null, indicatorRemaining: 0 });

    emitNoise(state, 'duct', 0, 2.0);
    stepTicks(state, 1);

    expect(tInRange.facing).toBe(-1);
    expect(tInRange.indicator).toBe('question');
    expect(tOutRange.facing).toBe(1);
    expect(tOutRange.indicator).toBeNull();
    expect(tOtherFloor.facing).toBe(1);
    expect(tOtherFloor.indicator).toBeNull();
  });
});
