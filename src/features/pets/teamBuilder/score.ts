import type { AbilityTrigger } from '../data/petAbilities/definitions';
import type { AbilityInput, MutationPityOutcome, PetInput, RecipeEntry } from './types';

const PERCENT = 100;
// A refund chance of 1 would make the sell chain infinite; the catalog never ships one.
const MAX_REFUND_CHANCE = 0.99;

export function matchesRecipe(ability: AbilityInput, recipe: readonly RecipeEntry[]): boolean {
  if (ability.weatherGated) return false;
  return recipe.some((r) => r.trigger === ability.trigger && (r.family === null || r.family === ability.family));
}

export function pick(team: readonly PetInput[], family: string, trigger: AbilityTrigger): AbilityInput[] {
  const out: AbilityInput[] = [];
  for (const pet of team) {
    for (const a of pet.abilities) {
      if (!a.weatherGated && a.family === family && a.trigger === trigger) out.push(a);
    }
  }
  return out;
}

export function sumChanceEffect(list: readonly AbilityInput[]): number {
  return list.reduce((sum, a) => sum + a.chance * a.effect, 0);
}

export function sumPerHour(list: readonly AbilityInput[]): number {
  return list.reduce((sum, a) => sum + a.perHour, 0);
}

export function sumChance(list: readonly AbilityInput[]): number {
  return list.reduce((sum, a) => sum + a.chance, 0);
}

/** Chance that at least one of the rolls fires (each pet rolls on its own, spec A3). */
export function anyChance(list: readonly AbilityInput[]): number {
  return 1 - list.reduce((miss, a) => miss * (1 - a.chance), 1);
}

/** Hits per pull when pull N is guaranteed: p / (1 − (1 − p)^N). */
export function pityRate(p: number, thresholdPulls: number): number {
  if (p <= 0) return 0;
  if (p >= 1 || thresholdPulls <= 0) return Math.min(1, p);
  const missAll = Math.pow(1 - p, thresholdPulls);
  return missAll >= 1 ? p : p / (1 - missAll);
}

/**
 * Relative gain of a +`boost` mutation chance once pity is counted: the guarantee
 * already lifts the base rate, so the boost is worth less than its face value.
 */
export function pityTrimmedGain(boost: number, outcomes: readonly MutationPityOutcome[]): number {
  if (boost <= 0 || outcomes.length === 0) return Math.max(0, boost);
  let base = 0;
  let boosted = 0;
  for (const o of outcomes) {
    base += pityRate(o.chance, o.thresholdPulls);
    boosted += pityRate(Math.min(1, o.chance * (1 + boost)), o.thresholdPulls);
  }
  return base > 0 ? boosted / base - 1 : boost;
}

/** Crop Refund keeps the crop, so it sells again: (1 + Σboost) / (1 − P(refund)) − 1 (spec A2). */
export function sellChainGain(boost: number, refundChance: number): number {
  const r = Math.min(MAX_REFUND_CHANCE, Math.max(0, refundChance));
  return (1 + boost) / (1 - r) - 1;
}

/** Double Hatch adds one egg's worth at most (spec A1); the mutation gain applies to every hatch. */
export function hatchMutationGain(doubleHatchChance: number, mutationGain: number): number {
  return (1 + doubleHatchChance) * (1 + mutationGain) - 1;
}

export function toPercent(fraction: number): number {
  return fraction * PERCENT;
}

export function fromPercent(percent: number): number {
  return percent / PERCENT;
}

/** Contribution of one pet to each family of a goal, used to keep each family's best carriers. */
export function familyContributions(pet: PetInput, recipe: readonly RecipeEntry[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const a of pet.abilities) {
    if (!matchesRecipe(a, recipe)) continue;
    const value = a.trigger === 'continuous' ? a.perHour : a.effect > 0 ? a.chance * a.effect : a.chance;
    out.set(a.family, (out.get(a.family) ?? 0) + value);
  }
  return out;
}
