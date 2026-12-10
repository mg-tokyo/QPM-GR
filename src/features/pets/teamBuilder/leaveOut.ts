import { averageOverDayCycle, computeStageRate } from '../data/petAbilities';
import type { AbilityRateContext } from '../data/petAbilities';
import type { AbilityTrigger } from '../data/petAbilities/definitions';
import { pick, sumPerHour } from './score';
import type { GoalDefinition, LeaveOutGoalKey } from './types';

export interface LeaveOutSource {
  abilityId: string;
  family: string;
  trigger: AbilityTrigger;
  weatherGated: boolean;
  hasChance: boolean;
  hasEffect: boolean;
}

export interface LeaveOutExclusions {
  families: ReadonlySet<string>;
  abilityIds: ReadonlySet<string>;
}

export interface LeaveOutRateInput {
  baseProbability: number | null;   // per-minute %, null = always on
  perProc: number | null;           // effect of one proc at STR 100; null = the proc itself is the effect
  scalesWithStrength: boolean;
}

export function leaveOutGoalKey(family: string): LeaveOutGoalKey {
  return `leaveOut:${family}`;
}

function unitOf(source: LeaveOutSource): string {
  if (!source.hasChance) return 'passiveEffect';
  return source.hasEffect ? 'effectPerHour' : 'procsPerHour';
}

/** One goal per continuous family left after the exclusions; a weather-only family makes none. */
export function generateLeaveOutGoals(
  sources: readonly LeaveOutSource[],
  exclusions: LeaveOutExclusions,
): GoalDefinition[] {
  const samples = new Map<string, LeaveOutSource>();
  for (const s of sources) {
    if (s.trigger !== 'continuous' || s.weatherGated) continue;
    if (exclusions.abilityIds.has(s.abilityId) || exclusions.families.has(s.family)) continue;
    if (!samples.has(s.family)) samples.set(s.family, s);
  }
  return [...samples.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([family, sample]) => ({
      key: leaveOutGoalKey(family),
      group: 'leaveOut',
      unit: unitOf(sample),
      recipe: [{ family, trigger: 'continuous' }],
      sampleAbilityId: sample.abilityId,
      score: (team) => ({ value: sumPerHour(pick(team, family, 'continuous')), tiebreak: [] }),
    }));
}

/**
 * Day-average value per hour at `strength`, crystal bonus forced to 0 (D5). Nocturnal pets
 * average every stage by its minutes; before the cycle is parsed, the live stage is used.
 */
export function leaveOutPerHour(input: LeaveOutRateInput, strength: number, context: AbilityRateContext): number {
  const evaluate = (c: AbilityRateContext): { value: number } => {
    const rate = computeStageRate(input.baseProbability ?? 0, strength, c, c.stage);
    const effect = input.perProc === null
      ? null
      : input.scalesWithStrength ? input.perProc * rate.multiplier : input.perProc;
    if (input.baseProbability === null) return { value: effect ?? 0 };
    return { value: rate.procsPerHour * (effect ?? 1) };
  };
  const noCrystal: AbilityRateContext = { ...context, strengthBonus: 0 };
  return (averageOverDayCycle(noCrystal, evaluate) ?? evaluate(noCrystal)).value;
}

export function strengthFor(pet: { strength: number; maxStrength: number | null }, atMax: boolean): number {
  return atMax && pet.maxStrength != null ? pet.maxStrength : pet.strength;
}
