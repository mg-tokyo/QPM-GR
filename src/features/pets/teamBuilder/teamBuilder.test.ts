import { describe, expect, it } from 'vitest';
import type { AbilityTrigger } from '../data/petAbilities/definitions';
import { getGoalDefinition } from './goals';
import { pityRate, pityTrimmedGain } from './score';
import { findBestTeam } from './search';
import type { AbilityInput, GoalDefinition, GoalKey, PetInput, ScoreContext } from './types';

const NO_PITY: ScoreContext = { mutationPity: [] };
const PITY: ScoreContext = {
  mutationPity: [
    { outcomeId: 'Gold', chance: 0.01, thresholdPulls: 200 },
    { outcomeId: 'Rainbow', chance: 0.001, thresholdPulls: 2000 },
  ],
};

function ab(family: string, trigger: AbilityTrigger, chance: number, effect = 0, weatherGated = false): AbilityInput {
  return { id: family, family, trigger, chance, effect, weatherGated, perHour: 0 };
}

let seq = 0;
function pet(abilities: AbilityInput[], extra: Partial<PetInput> = {}): PetInput {
  seq += 1;
  return {
    key: `p${seq}`,
    itemId: `item-${seq}`,
    name: null,
    species: 'Bee',
    location: 'hutch',
    strength: 100,
    xp: 0,
    abilities,
    ...extra,
  };
}

function goal(key: GoalKey): GoalDefinition {
  const g = getGoalDefinition(key);
  if (!g) throw new Error(`no goal ${key}`);
  return g;
}

describe('goal formulas', () => {
  it('crop selling chains Sell Boost through Crop Refund', () => {
    const team = [pet([ab('sellboost', 'sellAllCrops', 0.1, 20)]), pet([ab('producerefund', 'sellAllCrops', 0.2)])];
    // (1 + 0.1×20/100) / (1 − 0.2) − 1 = 1.02 / 0.8 − 1 = 27.5 %
    expect(goal('cropSelling').score(team, NO_PITY).value).toBeCloseTo(27.5, 9);
  });

  it('crop refund alone still counts, sell boost alone has no chain', () => {
    expect(goal('cropSelling').score([pet([ab('producerefund', 'sellAllCrops', 0.2)])], NO_PITY).value).toBeCloseTo(25, 9);
    expect(goal('cropSelling').score([pet([ab('sellboost', 'sellAllCrops', 0.1, 20)])], NO_PITY).value).toBeCloseTo(2, 9);
  });

  it('Double Hatch counts once per egg: two carriers combine as P(any), not a sum', () => {
    const team = [pet([ab('doublehatch', 'hatchEgg', 0.03)]), pet([ab('doublehatch', 'hatchEgg', 0.03)])];
    // 1 − 0.97² = 5.91 %
    expect(goal('rareHatching').score(team, NO_PITY).value).toBeCloseTo(5.91, 9);
  });

  it('Gold/Rainbow hatching multiplies the extra egg by the mutation gain', () => {
    const team = [pet([ab('petmutationboost', 'hatchEgg', 1, 7)]), pet([ab('doublehatch', 'hatchEgg', 0.03)])];
    // (1 + 0.03) × (1 + 0.07) − 1 = 10.21 %
    const s = goal('mutationHatching').score(team, NO_PITY);
    expect(s.value).toBeCloseTo(10.21, 9);
    expect(s.pityTrimmed).toBe(false);
  });

  it('pity trims the mutation boost below face value when outcomes are known', () => {
    const team = [pet([ab('petmutationboost', 'hatchEgg', 1, 7)])];
    const trimmed = goal('mutationHatching').score(team, PITY);
    expect(trimmed.pityTrimmed).toBe(true);
    expect(trimmed.value).toBeGreaterThan(0);
    expect(trimmed.value).toBeLessThan(7);
    expect(trimmed.value).toBeCloseTo(pityTrimmedGain(0.07, PITY.mutationPity) * 100, 9);
  });

  it('pity rate: p / (1 − (1 − p)^N)', () => {
    expect(pityRate(0.01, 200)).toBeCloseTo(0.01 / (1 - Math.pow(0.99, 200)), 12);
    expect(pityRate(0.5, 0)).toBe(0.5);
    expect(pityRate(0, 200)).toBe(0);
  });

  it('max-STR hatching sums chance × effect', () => {
    const team = [pet([ab('pethatchsizeboost', 'hatchEgg', 0.12, 2.4)]), pet([ab('pethatchsizeboost', 'hatchEgg', 0.06, 1.2)])];
    expect(goal('maxStrHatching').score(team, NO_PITY).value).toBeCloseTo(0.12 * 2.4 + 0.06 * 1.2, 9);
  });

  it('dust uses Pet Refund only as a tie-break', () => {
    const s = goal('dust').score([pet([ab('dustboost', 'sellPet', 0.1, 20)]), pet([ab('petrefund', 'sellPet', 0.05)])], NO_PITY);
    expect(s.value).toBeCloseTo(2, 9);
    expect(s.tiebreak[0]).toBeCloseTo(0.05, 9);
  });

  it('harvesting sums Double Harvest chances; pet refund is P(any)', () => {
    const two = [pet([ab('doubleharvest', 'harvest', 0.05)]), pet([ab('doubleharvest', 'harvest', 0.05)])];
    expect(goal('harvesting').score(two, NO_PITY).value).toBeCloseTo(10, 9);
    const refunds = [pet([ab('petrefund', 'sellPet', 0.05)]), pet([ab('petrefund', 'sellPet', 0.05)])];
    expect(goal('petRefund').score(refunds, NO_PITY).value).toBeCloseTo((1 - 0.95 * 0.95) * 100, 9);
  });

  it('weather-gated abilities score nothing', () => {
    const team = [pet([ab('sellboost', 'sellAllCrops', 0.1, 20, true)])];
    expect(goal('cropSelling').score(team, NO_PITY).value).toBeCloseTo(0, 9);
  });
});

describe('charge and capture', () => {
  const dawn = (): AbilityInput => ab('dawncapture', 'playerActivated', 1);
  const amber = (): AbilityInput => ab('ambercapture', 'playerActivated', 1);
  const thunder = (): AbilityInput => ab('thunderstruckgranter', 'playerActivated', 1);

  it('covers distinct abilities first, then a second copy', () => {
    const pool = [
      pet([dawn()], { strength: 100 }),
      pet([dawn()], { strength: 99 }),
      pet([amber()], { strength: 50 }),
      pet([thunder()], { strength: 40 }),
    ];
    const best = findBestTeam(goal('chargeCapture'), pool, NO_PITY);
    expect(best?.score.value).toBe(3);
    expect(best?.pets.map((p) => p.abilities[0]?.family).sort()).toEqual(['ambercapture', 'dawncapture', 'thunderstruckgranter']);
  });

  it('with two kinds only, the third slot is a second copy', () => {
    const pool = [pet([dawn()]), pet([dawn()]), pet([amber()]), pet([ab('sellboost', 'sellAllCrops', 0.1, 20)])];
    const best = findBestTeam(goal('chargeCapture'), pool, NO_PITY);
    expect(best?.score.value).toBe(2);
    expect(best?.score.tiebreak[0]).toBe(1);
  });

  it('keeps the only carrier of a pressed ability past the top-40 cut', () => {
    const strongDawns = Array.from({ length: 45 }, () => pet([dawn()], { strength: 100 }));
    const weakAmber = pet([amber()], { strength: 10 });
    const best = findBestTeam(goal('chargeCapture'), [...strongDawns, weakAmber], NO_PITY);
    expect(best?.helpersConsidered).toBe(41);
    expect(best?.score.value).toBe(2);
    expect(best?.pets.some((p) => p.key === weakAmber.key)).toBe(true);
  });
});

describe('search', () => {
  it('ties go to pets already out, then more XP', () => {
    const a = pet([ab('doubleharvest', 'harvest', 0.05)], { location: 'hutch', xp: 900 });
    const b = pet([ab('doubleharvest', 'harvest', 0.05)], { location: 'active', xp: 0 });
    const c = pet([ab('doubleharvest', 'harvest', 0.05)], { location: 'hutch', xp: 100 });
    const d = pet([ab('doubleharvest', 'harvest', 0.05)], { location: 'hutch', xp: 500 });
    const best = findBestTeam(goal('harvesting'), [a, b, c, d], NO_PITY);
    expect(best?.pets.map((p) => p.key).sort()).toEqual([a.key, b.key, d.key].sort());
  });

  it('picks the cross-family mix when it beats three of one family', () => {
    const boosts = Array.from({ length: 3 }, () => pet([ab('sellboost', 'sellAllCrops', 0.1, 20)]));
    const refund = pet([ab('producerefund', 'sellAllCrops', 0.2)]);
    const best = findBestTeam(goal('cropSelling'), [...boosts, refund], NO_PITY);
    // two boosts + refund: 1.04 / 0.8 − 1 = 30 %; three boosts: 6 %
    expect(best?.score.value).toBeCloseTo(30, 9);
    expect(best?.combosScored).toBe(4);
  });

  it('no helper → null; fewer than three helpers form the team', () => {
    expect(findBestTeam(goal('harvesting'), [pet([ab('sellboost', 'sellAllCrops', 0.1, 20)])], NO_PITY)).toBeNull();
    const one = findBestTeam(goal('harvesting'), [pet([ab('doubleharvest', 'harvest', 0.05)])], NO_PITY);
    expect(one?.pets).toHaveLength(1);
    expect(one?.combosScored).toBe(1);
  });
});
