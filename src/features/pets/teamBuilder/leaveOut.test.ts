import { describe, expect, it } from 'vitest';
import type { DayCycleData } from '../../../catalogs/logic/dayCycleCatalog';
import type { AbilityRateContext } from '../data/petAbilities';
import { generateLeaveOutGoals, leaveOutGoalKey, leaveOutPerHour, strengthFor } from './leaveOut';
import type { LeaveOutExclusions, LeaveOutRateInput, LeaveOutSource } from './leaveOut';
import { findBestTeam } from './search';
import type { AbilityInput, PetInput } from './types';

// Test data only: build 1989 cycle values (REL-6 spec F13). Production reads them from bundle text.
const CYCLE: DayCycleData = {
  stages: [
    { id: 'day', minutes: 210 },
    { id: 'sunset', minutes: 10 },
    { id: 'midnight', minutes: 10 },
    { id: 'sunrise', minutes: 10 },
  ],
  stageOrder: null,
  nocturnalBonus: { day: 0, sunset: 15, midnight: 20, sunrise: 10 },
  chanceCapPerMinute: 0.99,
  crystalModifiers: null,
};

const DAY_CTX: AbilityRateContext = { isNocturnal: false, stage: 'day', strengthBonus: 0, dayCycle: CYCLE };
const NIGHT_PET_CTX: AbilityRateContext = { ...DAY_CTX, isNocturnal: true };
const NO_EXCLUSIONS: LeaveOutExclusions = { families: new Set(), abilityIds: new Set() };

function src(family: string, extra: Partial<LeaveOutSource> = {}): LeaveOutSource {
  return {
    abilityId: `${family}-id`,
    family,
    trigger: 'continuous',
    weatherGated: false,
    hasChance: true,
    hasEffect: true,
    ...extra,
  };
}

/** Procs per hour at a fixed per-minute chance, per-second compounding (dayStage.ts:107-111). */
function procsPerHour(chancePerMinute: number): number {
  return 3600 * (1 - Math.pow(1 - chancePerMinute, 1 / 60));
}

describe('leave-out goal generation', () => {
  it('a continuous family the code has never seen becomes a goal', () => {
    const goals = generateLeaveOutGoals([src('brandnewboost'), src('plantgrowthboost')], NO_EXCLUSIONS);
    expect(goals.map((g) => g.key)).toEqual([leaveOutGoalKey('brandnewboost'), leaveOutGoalKey('plantgrowthboost')]);
    expect(goals[0]?.group).toBe('leaveOut');
    expect(goals[0]?.sampleAbilityId).toBe('brandnewboost-id');
  });

  it('excluded families and ability ids, trigger abilities and weather-only families make none', () => {
    const exclusions: LeaveOutExclusions = { families: new Set(['hungerrestore']), abilityIds: new Set(['Copycat']) };
    const goals = generateLeaveOutGoals(
      [
        src('hungerrestore'),
        src('copycat', { abilityId: 'Copycat' }),
        src('sellboost', { trigger: 'sellAllCrops' }),
        src('snowonly', { weatherGated: true }),
        src('granted:gold', { hasEffect: false }),
      ],
      exclusions,
    );
    expect(goals.map((g) => g.key)).toEqual([leaveOutGoalKey('granted:gold')]);
    expect(goals[0]?.unit).toBe('procsPerHour');
  });

  it('unit follows the family: per-hour effect, procs, or an always-on effect', () => {
    const goals = generateLeaveOutGoals(
      [src('a'), src('b', { hasEffect: false }), src('c', { hasChance: false })],
      NO_EXCLUSIONS,
    );
    expect(goals.map((g) => g.unit)).toEqual(['effectPerHour', 'procsPerHour', 'passiveEffect']);
  });
});

describe('leave-out rates', () => {
  const growth: LeaveOutRateInput = { baseProbability: 24, perProc: 3, scalesWithStrength: true };

  it('day pet: procs/h × effect at STR, crystal bonus ignored', () => {
    // STR 50: chance/min = 24 % × 0.5 = 12 %; effect = 3 × 0.5
    const expected = procsPerHour(0.12) * 1.5;
    expect(leaveOutPerHour(growth, 50, DAY_CTX)).toBeCloseTo(expected, 9);
    expect(leaveOutPerHour(growth, 50, { ...DAY_CTX, strengthBonus: 10 })).toBeCloseTo(expected, 9);
  });

  it('nocturnal pet: every stage weighted by its minutes, with the stage bonus', () => {
    const stageValue = (bonus: number): number => {
      const m = (50 + bonus) / 100;
      return procsPerHour(0.24 * m) * 3 * m;
    };
    const expected = (210 * stageValue(0) + 10 * stageValue(15) + 10 * stageValue(20) + 10 * stageValue(10)) / 240;
    expect(leaveOutPerHour(growth, 50, NIGHT_PET_CTX)).toBeCloseTo(expected, 9);
    expect(leaveOutPerHour(growth, 50, NIGHT_PET_CTX)).toBeGreaterThan(leaveOutPerHour(growth, 50, DAY_CTX));
  });

  it('chance-only counts procs; always-on counts the scaled effect; raw effect ignores STR', () => {
    expect(leaveOutPerHour({ baseProbability: 0.72, perProc: null, scalesWithStrength: true }, 100, DAY_CTX))
      .toBeCloseTo(procsPerHour(0.0072), 9);
    expect(leaveOutPerHour({ baseProbability: null, perProc: 10, scalesWithStrength: true }, 80, DAY_CTX))
      .toBeCloseTo(8, 9);
    expect(leaveOutPerHour({ baseProbability: 30, perProc: 2, scalesWithStrength: false }, 50, DAY_CTX))
      .toBeCloseTo(procsPerHour(0.15) * 2, 9);
  });

  it('unparsed cycle falls back to the live stage', () => {
    const unparsed: AbilityRateContext = { ...NIGHT_PET_CTX, stage: 'midnight', dayCycle: { ...CYCLE, stages: null } };
    const m = 0.7;
    expect(leaveOutPerHour(growth, 50, unparsed)).toBeCloseTo(procsPerHour(0.24 * m) * 3 * m, 9);
  });
});

describe('at max', () => {
  const growth: LeaveOutRateInput = { baseProbability: 24, perProc: 3, scalesWithStrength: true };
  const strong = { strength: 90, maxStrength: 92 };
  const growing = { strength: 60, maxStrength: 100 };

  function petAt(key: string, strength: number): PetInput {
    const ability: AbilityInput = {
      id: 'PlantGrowthBoost',
      family: 'plantgrowthboost',
      trigger: 'continuous',
      chance: 1,
      effect: 0,
      weatherGated: false,
      perHour: leaveOutPerHour(growth, strength, DAY_CTX),
    };
    return { key, itemId: key, name: null, species: 'Bee', location: 'hutch', strength, xp: 0, abilities: [ability] };
  }

  it('strength basis switches to max STR, and the pick follows', () => {
    expect(strengthFor(growing, false)).toBe(60);
    expect(strengthFor(growing, true)).toBe(100);
    expect(strengthFor({ strength: 70, maxStrength: null }, true)).toBe(70);

    const goal = generateLeaveOutGoals([src('plantgrowthboost')], NO_EXCLUSIONS)[0];
    if (!goal) throw new Error('no goal');
    // Two fillers at STR 95 always make the team, so strong and growing contest the third slot.
    const filler = [petAt('f1', 95), petAt('f2', 95)];
    const pick = (atMax: boolean): string[] => {
      const pool = [petAt('strong', strengthFor(strong, atMax)), petAt('growing', strengthFor(growing, atMax)), ...filler];
      return findBestTeam(goal, pool, { mutationPity: [] })?.pets.map((p) => p.key) ?? [];
    };
    expect(pick(false)).toContain('strong');
    expect(pick(false)).not.toContain('growing');
    expect(pick(true)).toContain('growing');
    expect(pick(true)).not.toContain('strong');
  });
});
