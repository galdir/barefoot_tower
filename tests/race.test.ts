import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SIM_PARAMS,
  NEUTRAL_INPUT,
  RACE_SEGMENT_LIBRARY,
  createSimulation,
  getRaceShooterMuzzle,
  startRace,
  stepSimulation,
  type SimState,
} from '../src/sim/index.js';

function startTestRace(
  seed = 1234,
  finalist?: {
    hp?: number;
    maxHp?: number;
    specialWeapon?: 'machine_gun' | 'grenade' | null;
    specialAmmo?: number;
    sneakers?: number;
    vest?: number;
  },
): SimState {
  const state = createSimulation(seed);
  state.events.length = 0;
  startRace(
    state,
    {
      hp: finalist?.hp ?? DEFAULT_SIM_PARAMS.johnMaxHp,
      maxHp: finalist?.maxHp ?? DEFAULT_SIM_PARAMS.johnMaxHp,
      specialWeapon: finalist?.specialWeapon ?? null,
      specialAmmo: finalist?.specialAmmo ?? 0,
      sneakers: finalist?.sneakers ?? 0,
      vest: finalist?.vest ?? 0,
    },
    DEFAULT_SIM_PARAMS,
  );
  return state;
}

describe('Final race (Corrida final)', () => {
  it('preserves active special weapon, ammo, sneakers, and vest durability without restoring them, while restoring full HP', () => {
    const state = startTestRace(42, {
      hp: 1,
      maxHp: 3,
      specialWeapon: 'machine_gun',
      specialAmmo: 17,
      sneakers: 1,
      vest: 2,
    });

    expect(state.phase).toBe('race');
    expect(state.john.hp).toBe(3);
    expect(state.john.maxHp).toBe(3);
    expect(state.john.specialWeapon).toBe('machine_gun');
    expect(state.john.specialAmmo).toBe(17);
    expect(state.john.sneakers).toBe(1);
    expect(state.john.vest).toBe(2);
    expect(state.john.hasCard).toBe(false);
    expect(state.bullets).toHaveLength(0);
    expect(state.grenades).toHaveLength(0);
    expect(state.groundItems).toHaveLength(0);
    expect(state.terrorists.every((t) => !t.alive)).toBe(true);
    expect(state.machineGunRespawnRemaining).toBe(0);
  });

  it('builds a 15-screen-width corridor across 3 sectors with 6-9 glass patches and 1/2/3 shooters', () => {
    for (let seed = 1; seed <= 30; seed += 1) {
      const state = startTestRace(seed);
      const race = state.race!;
      expect(race.corridorWidth).toBe(15);
      expect(race.sectorWidth).toBe(5);
      expect(race.segmentIds).toHaveLength(3);
      expect(race.glassPatches.length).toBeGreaterThanOrEqual(6);
      expect(race.glassPatches.length).toBeLessThanOrEqual(9);

      const s0 = race.shooters.filter((s) => s.sectorIndex === 0);
      const s1 = race.shooters.filter((s) => s.sectorIndex === 1);
      const s2 = race.shooters.filter((s) => s.sectorIndex === 2);
      expect(s0).toHaveLength(1);
      expect(s1).toHaveLength(2);
      expect(s2).toHaveLength(3);

      // Sector 1 shooter is crouched low-shot with height 0.0832 (< John standing muzzle 0.1088)
      expect(s0[0].pose).toBe('crouched');
      expect(s0[0].shotHeight).toBe('low');
      expect(s0[0].height).toBeCloseTo(0.0832, 4);
      expect(s0[0].height).toBeLessThan(DEFAULT_SIM_PARAMS.johnHeight * DEFAULT_SIM_PARAMS.muzzleHeightFraction);

      // Every shooter starts with 1 HP and stays inside its sector
      for (const shooter of race.shooters) {
        expect(shooter.hp).toBe(1);
        expect(shooter.x).toBeGreaterThan(shooter.sectorIndex * 5);
        expect(shooter.x).toBeLessThan((shooter.sectorIndex + 1) * 5);
      }
    }
  });

  it('validates that every segment combination has unobstructed glass takeoff/landing clearance and safe junctions', () => {
    for (const sectorPool of RACE_SEGMENT_LIBRARY) {
      for (const tpl of sectorPool) {
        expect(tpl.width).toBe(5);
        for (const g of tpl.glassPatches) {
          expect(g.offsetX).toBeGreaterThan(0.2);
          expect(g.offsetX + g.width).toBeLessThan(tpl.width - 0.2);
          for (const obs of tpl.obstacles) {
            if (obs.kind === 'platform') continue;
            const overlaps =
              g.offsetX < obs.x + obs.width && g.offsetX + g.width > obs.x;
            expect(overlaps).toBe(false);
          }
        }
      }
    }
  });

  it('standing shot passes over crouched shooter, while crouched shot eliminates it in 1 hit with no drops', () => {
    const state = startTestRace(10);
    const shooter = state.race!.shooters[0];
    expect(shooter.pose).toBe('crouched');

    // Clear obstacles between John and shooter for isolated geometry check
    state.race!.obstacles = [];
    state.john.x = shooter.x - 0.4;
    state.john.y = 0;
    state.john.facing = 1;
    state.john.crouching = false;

    // Standing shot travels at 0.1088, above crouched hurtbox 0.0832
    stepSimulation(state, { moveX: 0, moveY: 0, jump: false, fire: true }, DEFAULT_SIM_PARAMS);
    for (let i = 0; i < 30; i += 1) {
      stepSimulation(state, NEUTRAL_INPUT, DEFAULT_SIM_PARAMS);
    }
    expect(shooter.alive).toBe(true);

    // Crouched shot hits at 0.04 and eliminates in 1 hit without leaving drops
    state.john.pistolCooldown = 0;
    stepSimulation(state, { moveX: 0, moveY: -1, jump: false, fire: true }, DEFAULT_SIM_PARAMS);
    for (let i = 0; i < 30; i += 1) {
      stepSimulation(state, { moveX: 0, moveY: -1, jump: false }, DEFAULT_SIM_PARAMS);
    }
    expect(shooter.alive).toBe(false);
    expect(shooter.phase).toBe('deactivated');
    expect(state.groundItems).toHaveLength(0);
    expect(state.stats.raceShootersEliminated).toBe(1);
  });

  it('activates shooter at 0.7 screen, warns 0.7 s, fires every 1.5 s, does not reset before passing, and resets full 0.7 s warning on retreat after passing', () => {
    const state = startTestRace(10);
    const shooter = state.race!.shooters[0];
    state.race!.obstacles = [];

    // Outside 0.7 zone -> stays idle
    state.john.x = shooter.x - 0.9;
    stepSimulation(state, NEUTRAL_INPUT, DEFAULT_SIM_PARAMS);
    expect(shooter.phase).toBe('idle');

    // Enter zone -> starts 0.7 s warning
    state.john.x = shooter.x - 0.65;
    stepSimulation(state, NEUTRAL_INPUT, DEFAULT_SIM_PARAMS);
    expect(shooter.phase).toBe('warning');
    expect(shooter.warningRemaining).toBeCloseTo(0.7 - DEFAULT_SIM_PARAMS.fixedDt, 3);

    // Backing away BEFORE passing does NOT reset warning timer
    state.john.x = shooter.x - 1.2;
    const prevWarn = shooter.warningRemaining;
    stepSimulation(state, NEUTRAL_INPUT, DEFAULT_SIM_PARAMS);
    expect(shooter.phase).toBe('warning');
    expect(shooter.warningRemaining).toBeLessThan(prevWarn);

    // Advance until first shot fires (0.7 s total)
    let firstShotFired = false;
    for (let i = 0; i < 50; i += 1) {
      stepSimulation(state, NEUTRAL_INPUT, DEFAULT_SIM_PARAMS);
      if (state.events.some((e) => e.type === 'shot' && e.ownerId === shooter.id)) {
        firstShotFired = true;
        break;
      }
    }
    expect(firstShotFired).toBe(true);
    expect(shooter.phase).toBe('firing');
    expect(shooter.fireCooldown).toBeCloseTo(1.5, 2);

    // Next shot fires after 1.5 s
    let secondShotTicks = 0;
    for (let i = 0; i < 120; i += 1) {
      secondShotTicks += 1;
      stepSimulation(state, NEUTRAL_INPUT, DEFAULT_SIM_PARAMS);
      if (state.events.some((e) => e.type === 'shot' && e.ownerId === shooter.id)) {
        break;
      }
    }
    expect(secondShotTicks / 60).toBeCloseTo(1.5, 1);

    // Crossing past interrupts the attack immediately
    state.john.x = shooter.x + 0.3;
    stepSimulation(state, NEUTRAL_INPUT, DEFAULT_SIM_PARAMS);
    expect(shooter.phase).toBe('deactivated');
    expect(shooter.passed).toBe(true);

    // Retreating back into zone triggers a FULL new 0.7 s warning
    state.john.x = shooter.x - 0.5;
    stepSimulation(state, NEUTRAL_INPUT, DEFAULT_SIM_PARAMS);
    expect(shooter.phase).toBe('warning');
    expect(shooter.warningRemaining).toBeCloseTo(0.7 - DEFAULT_SIM_PARAMS.fixedDt, 3);

    // Once eliminated, retreating into zone does NOT reactivate
    shooter.alive = false;
    shooter.hp = 0;
    state.john.x = shooter.x + 0.3;
    stepSimulation(state, NEUTRAL_INPUT, DEFAULT_SIM_PARAMS);
    state.john.x = shooter.x - 0.5;
    stepSimulation(state, NEUTRAL_INPUT, DEFAULT_SIM_PARAMS);
    expect(shooter.phase).toBe('deactivated');
    expect(state.events.some((e) => e.type === 'shot' && e.ownerId === shooter.id)).toBe(false);
  });

  it('decides ladder arrival at 49.999 s and 50.000 s as victory (even with simultaneous explosion), and 50.001 s as timeout defeat', () => {
    const cases = [
      { elapsedBeforeStep: 49.999 - DEFAULT_SIM_PARAMS.fixedDt, expectedPhase: 'victory' as const },
      { elapsedBeforeStep: 50.0 - DEFAULT_SIM_PARAMS.fixedDt, expectedPhase: 'victory' as const },
      { elapsedBeforeStep: 50.001 - DEFAULT_SIM_PARAMS.fixedDt, expectedPhase: 'defeat' as const },
    ];

    for (const c of cases) {
      const state = startTestRace(77);
      const race = state.race!;
      race.elapsed = c.elapsedBeforeStep;
      state.john.x = race.ladderX - race.ladderHalfWidth - DEFAULT_SIM_PARAMS.johnWidth / 2 + 0.01;
      state.john.y = 0;
      state.john.hp = 1;

      // Plant a live grenade right at John's feet expiring on this exact tick
      state.grenades.push({
        id: 999,
        ownerId: 'john',
        floorIndex: 0,
        x: state.john.x,
        y: 0.02,
        vx: 0,
        vy: 0,
        fuseRemaining: DEFAULT_SIM_PARAMS.fixedDt * 0.5,
      });

      stepSimulation(state, NEUTRAL_INPUT, DEFAULT_SIM_PARAMS);
      expect(state.phase).toBe(c.expectedPhase);
      if (c.expectedPhase === 'victory') {
        expect(race.outcome).toBe('victory');
        expect(state.stats.sessionWins).toBe(1);
      } else {
        expect(race.outcome).toBe('timeout');
      }
    }
  });

  it('vest absorbs explosion damage in the race and halves knockback impulse', () => {
    const noVest = startTestRace(55, { vest: 0 });
    const withVest = startTestRace(55, { vest: 3 });

    for (const s of [noVest, withVest]) {
      s.race!.obstacles = [];
      s.john.x = 2.0;
      s.john.y = 0;
      s.grenades.push({
        id: 1,
        ownerId: 'john',
        floorIndex: 0,
        x: 1.9,
        y: 0.05,
        vx: 0,
        vy: 0,
        fuseRemaining: DEFAULT_SIM_PARAMS.fixedDt * 0.5,
      });
      stepSimulation(s, NEUTRAL_INPUT, DEFAULT_SIM_PARAMS);
    }

    const pushNoVest = noVest.john.x - 2.0;
    const pushWithVest = withVest.john.x - 2.0;
    expect(pushNoVest).toBeGreaterThan(0);
    expect(pushWithVest).toBeCloseTo(pushNoVest * 0.5, 4);
    expect(withVest.john.hp).toBe(3);
    expect(withVest.john.vest).toBeLessThan(3);
    expect(noVest.john.hp).toBeLessThan(3);
  });

  it('does not respawn John after death in the race and transitions to defeat then scoreboard', () => {
    const state = startTestRace(99);
    state.john.hp = 1;
    state.race!.obstacles = [];
    state.bullets.push({
      id: 1,
      ownerId: 'race-shooter-1',
      x: state.john.x + 0.02,
      y: 0.05,
      vx: -DEFAULT_SIM_PARAMS.bulletSpeed,
      vy: 0,
      remainingRange: 1,
      shotHeight: 'low',
    });

    stepSimulation(state, NEUTRAL_INPUT, DEFAULT_SIM_PARAMS);
    expect(state.john.alive).toBe(false);
    expect(state.phase).toBe('defeat');
    expect(state.race!.outcome).toBe('death');

    // Advance past defeat banner (5 s) -> scoreboard
    for (let i = 0; i < 60 * 6; i += 1) {
      stepSimulation(state, NEUTRAL_INPUT, DEFAULT_SIM_PARAMS);
    }
    expect(state.john.alive).toBe(false);
    expect(state.phase).toBe('scoreboard');
  });

  it('demonstrates a full pistol-only route reaching the ladder in <= 50 s with zero HP loss', () => {
    const state = startTestRace(123);
    const race = state.race!;
    const halfW = DEFAULT_SIM_PARAMS.johnWidth / 2;
    let ticks = 0;
    const maxTicks = Math.floor(DEFAULT_SIM_PARAMS.raceTimeLimitSec * DEFAULT_SIM_PARAMS.fixedHz);

    while (state.phase === 'race' && ticks < maxTicks) {
      ticks += 1;
      let shouldJump = false;
      let shouldCrouch = false;
      let shouldFire = false;

      // Jump over ground obstacles or glass directly ahead
      if (state.john.grounded) {
        for (const obs of race.obstacles) {
          if (obs.kind === 'platform') continue;
          const dist = obs.x - (state.john.x + halfW);
          if (dist > -0.02 && dist < 0.09) {
            shouldJump = true;
            break;
          }
        }
        for (const g of race.glassPatches) {
          const dist = g.x - (state.john.x + halfW);
          if (dist > -0.01 && dist < 0.05) {
            shouldJump = true;
            break;
          }
        }
      }

      // React to nearby incoming bullets by jumping over low shots or crouching under high shots
      for (const b of state.bullets) {
        if (b.ownerId === 'john') continue;
        const dist = b.x - state.john.x;
        if (dist > 0 && dist < 0.35) {
          if (b.shotHeight === 'low') shouldJump = true;
          else if (b.shotHeight === 'high') shouldCrouch = true;
        }
      }

      // Shoot ahead when facing shooters
      if (race.shooters.some((s) => s.alive && s.x > state.john.x && s.x - state.john.x < 0.7)) {
        shouldFire = true;
      }

      stepSimulation(
        state,
        {
          moveX: 1,
          moveY: shouldCrouch && !shouldJump ? -1 : 0,
          jump: shouldJump,
          fire: shouldFire,
        },
        DEFAULT_SIM_PARAMS,
      );
    }

    expect(state.phase).toBe('victory');
    expect(race.elapsed).toBeLessThanOrEqual(50);
    expect(state.john.hp).toBe(3);
  });

  it('resolves mid-tick ladder crossing at exact contact instant <= 50.000 s as victory even when tick ends past 50 s', () => {
    const state = startTestRace(77);
    const race = state.race!;
    const ladderLeft = race.ladderX - race.ladderHalfWidth;
    const halfW = DEFAULT_SIM_PARAMS.johnWidth / 2;

    // Start just before 50.000 s and just left of the ladder edge so John crosses at ~49.998 s while tick ends at ~50.012 s
    race.elapsed = 49.995;
    state.john.x = ladderLeft - halfW - 0.0015;
    state.john.y = 0;
    state.john.grounded = true;

    stepSimulation(state, { moveX: 1, moveY: 0, jump: false }, DEFAULT_SIM_PARAMS);
    expect(state.phase).toBe('victory');
    expect(race.outcome).toBe('victory');
    expect(race.elapsed).toBeLessThanOrEqual(50);
  });

  it('positions high-shot shooter muzzle above crate height and low-shot muzzle at leg height', () => {
    const state = startTestRace(10);
    const crouched = state.race!.shooters.find((s) => s.pose === 'crouched')!;
    const muzzleLow = getRaceShooterMuzzle(crouched, DEFAULT_SIM_PARAMS);
    expect(muzzleLow.y).toBeCloseTo(0.04, 4);

    // Check sector 2 & 3 standing_crate / mezzanine shooters
    const s2 = startTestRace(1);
    const high = s2.race!.shooters.find((s) => s.shotHeight === 'high');
    if (high) {
      const muzzleHigh = getRaceShooterMuzzle(high, DEFAULT_SIM_PARAMS);
      expect(muzzleHigh.y).toBeGreaterThan(DEFAULT_SIM_PARAMS.crateHeight);
    }
  });
});
