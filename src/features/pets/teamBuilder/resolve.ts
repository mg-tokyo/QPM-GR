import { getAbilityDef } from '../../../catalogs/gameCatalogs';
import { getPityEggIds, getPityOutcomes } from '../../../catalogs/pityThresholds';
import {
  FOOD_FAMILY_KEYS,
  ISOLATED_ABILITY_IDS,
  OPTIMIZER_HIDDEN_FAMILY_KEYS,
  TIER_INDEPENDENT_FAMILY_IDS,
  getAbilityFamilyKey,
  resolveCatalogScaledParameterValue,
} from '../compare';
import { getAbilityDefinition, getAbilityRateContext, getAllAbilityDefinitions } from '../data/petAbilities';
import type { AbilityDefinition, AbilityRateContext } from '../data/petAbilities';
import { getCollectedPetIdentityKey, type CollectedPet } from '../optimizer';
import { isRecord } from '../../../utils/typeGuards';
import { leaveOutPerHour, strengthFor, type LeaveOutExclusions, type LeaveOutSource } from './leaveOut';
import type { AbilityInput, MutationPityOutcome, PetInput } from './types';

const STRENGTH_BASELINE = 100;
// Crop Eater eats the crops it pays for (spec F13): never a goal to leave out for.
const LEAVE_OUT_EXCLUDED_FAMILIES = new Set(['produceeater']);

export function familyKeyOf(abilityId: string): string {
  return getAbilityFamilyKey(abilityId).trim().toLowerCase();
}

function grantedMutationsOf(abilityId: string): string[] {
  const params: unknown = getAbilityDef(abilityId)?.baseParameters;
  if (!isRecord(params)) return [];
  const raw = params['grantedMutations'];
  if (!Array.isArray(raw)) return [];
  return raw.filter((m): m is string => typeof m === 'string' && m.length > 0);
}

/** Granters split per granted mutation; Seed Finder tiers are distinct roles (compare/constants.ts:15). */
function familiesOf(def: AbilityDefinition): string[] {
  const granted = grantedMutationsOf(def.id);
  if (granted.length > 0) return granted.map((m) => `granted:${m.toLowerCase()}`);
  if (TIER_INDEPENDENT_FAMILY_IDS.has(def.id)) return [def.id.replace(/_NEW$/i, '').toLowerCase()];
  return [familyKeyOf(def.id)];
}

function perProcOf(def: AbilityDefinition): number | null {
  return def.effectValuePerProc ?? def.effectBaseValue ?? null;
}

/**
 * Trigger abilities: c = min(1, baseProbability/100 × (S + crystal)/100), 1 when the catalog has
 * no chance. Continuous abilities also carry their day-average value per hour at S, no crystal (D5).
 */
export function resolveAbility(
  rawId: string,
  strength: number,
  crystalBonus = 0,
  rateContext: AbilityRateContext | null = null,
): AbilityInput[] {
  const def = getAbilityDefinition(rawId);
  if (!def) return [];
  const actStrength = strength + crystalBonus;
  const scale = Math.max(0, actStrength) / STRENGTH_BASELINE;
  const chance = def.baseProbability == null
    ? 1
    : Math.min(1, Math.max(0, (def.baseProbability / 100) * scale));
  const perHour = def.trigger === 'continuous' && rateContext
    ? leaveOutPerHour(
      {
        baseProbability: def.baseProbability ?? null,
        perProc: perProcOf(def),
        scalesWithStrength: def.strengthScalesEffect !== false,
      },
      strength,
      rateContext,
    )
    : 0;
  const base = {
    id: def.id,
    trigger: def.trigger,
    chance,
    effect: resolveCatalogScaledParameterValue(def.id, actStrength)?.value ?? 0,
    weatherGated: def.requiredWeather != null,
    ...(def.requiredWeather ? { requiredWeather: def.requiredWeather } : {}),
    perHour,
  };
  return familiesOf(def).map((family) => ({ ...base, family }));
}

export interface PetInputOptions {
  atMax?: boolean;
  crystalBonus?: number;
}

export function toPetInput(pet: CollectedPet, options: PetInputOptions = {}): PetInput {
  const strength = strengthFor(pet, options.atMax === true);
  const rateContext = getAbilityRateContext(pet.species);
  const ids = pet.abilityIds.length > 0 ? pet.abilityIds : pet.abilities;
  const abilities: AbilityInput[] = [];
  for (const id of ids) abilities.push(...resolveAbility(id, strength, options.crystalBonus ?? 0, rateContext));
  return {
    key: getCollectedPetIdentityKey(pet),
    itemId: pet.itemId,
    name: pet.name,
    species: pet.species,
    location: pet.location,
    strength,
    xp: pet.xp ?? 0,
    abilities,
  };
}

/** Every catalog ability as a leave-out source, one per family it counts for. */
export function leaveOutSources(): LeaveOutSource[] {
  const out: LeaveOutSource[] = [];
  for (const def of getAllAbilityDefinitions()) {
    for (const family of familiesOf(def)) {
      out.push({
        abilityId: def.id,
        family,
        trigger: def.trigger,
        weatherGated: def.requiredWeather != null,
        hasChance: def.baseProbability != null,
        hasEffect: perProcOf(def) != null,
      });
    }
  }
  return out;
}

export function leaveOutExclusions(): LeaveOutExclusions {
  return {
    families: new Set([...FOOD_FAMILY_KEYS, ...OPTIMIZER_HIDDEN_FAMILY_KEYS, ...LEAVE_OUT_EXCLUDED_FAMILIES]),
    abilityIds: ISOLATED_ABILITY_IDS,
  };
}

/** Gold/Rainbow guarantees; every egg carries the same growth-mutation outcomes (pityThresholds.ts:187). */
export function resolveMutationPity(): MutationPityOutcome[] {
  const eggId = getPityEggIds()[0];
  if (!eggId) return [];
  return getPityOutcomes({ kind: 'egg', id: eggId })
    .filter((o) => o.roll === 'mutation')
    .map((o) => ({ outcomeId: o.outcomeId, chance: o.chance, thresholdPulls: o.thresholdPulls }));
}

/** Distinct pressed-ability families in the catalog: the M of "N of M covered". */
export function countPressedFamilies(): number {
  const families = new Set<string>();
  for (const def of getAllAbilityDefinitions()) {
    if (def.trigger === 'playerActivated') families.add(familyKeyOf(def.id));
  }
  return families.size;
}
