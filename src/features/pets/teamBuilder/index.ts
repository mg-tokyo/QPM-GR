import { getCrystalStrengthBonus } from '../data/petAbilities';
import { collectAllPets, dedupeCollectedPets } from '../optimizer';
import { ACT_GOALS } from './goals';
import { generateLeaveOutGoals } from './leaveOut';
import {
  countPressedFamilies,
  leaveOutExclusions,
  leaveOutSources,
  resolveMutationPity,
  toPetInput,
} from './resolve';
import { findBestTeam } from './search';
import type { BuildOptions, GoalDefinition, GoalGroup, GoalKey, PetInput, ScoreContext, TeamResult } from './types';

export type {
  AbilityInput,
  BuildOptions,
  GoalGroup,
  GoalKey,
  GoalScore,
  PetInput,
  TeamResult,
  WeatherGatedAbility,
} from './types';
export { findBestTeam } from './search';

export interface GoalInfo {
  key: GoalKey;
  group: GoalGroup;
  unit: string;
  sampleAbilityId?: string;
}

export interface GoalTeamsSnapshot {
  pool: number;
  pressedTotal: number;
  atMax: boolean;
  crystalBonus: number;      // added to act goals only (D5)
  teams: Partial<Record<GoalKey, TeamResult | null>>;
}

function allGoals(): GoalDefinition[] {
  return [...ACT_GOALS, ...generateLeaveOutGoals(leaveOutSources(), leaveOutExclusions())];
}

export function listGoals(): GoalInfo[] {
  return allGoals().map((g) => ({
    key: g.key,
    group: g.group,
    unit: g.unit,
    ...(g.sampleAbilityId ? { sampleAbilityId: g.sampleAbilityId } : {}),
  }));
}

async function loadPool(atMax: boolean, crystalBonus: number): Promise<PetInput[]> {
  const pets = dedupeCollectedPets(await collectAllPets());
  return pets.map((pet) => toPetInput(pet, { atMax, crystalBonus }));
}

function scoreContext(): ScoreContext {
  return { mutationPity: resolveMutationPity() };
}

/** Best team per goal for the player's pets (active, bag, hutch), at current STR or `atMax`. */
export async function buildGoalTeams(
  options: BuildOptions & { keys?: readonly GoalKey[] } = {},
): Promise<GoalTeamsSnapshot> {
  const atMax = options.atMax === true;
  const crystalBonus = getCrystalStrengthBonus();
  const pool = await loadPool(atMax, crystalBonus);
  const ctx = scoreContext();
  const teams: Partial<Record<GoalKey, TeamResult | null>> = {};
  for (const goal of allGoals()) {
    if (options.keys && !options.keys.includes(goal.key)) continue;
    teams[goal.key] = findBestTeam(goal, pool, ctx);
  }
  return { pool: pool.length, pressedTotal: countPressedFamilies(), atMax, crystalBonus, teams };
}

export async function buildGoalTeam(key: GoalKey, options: BuildOptions = {}): Promise<TeamResult | null> {
  const goal = allGoals().find((g) => g.key === key);
  if (!goal) return null;
  const pool = await loadPool(options.atMax === true, getCrystalStrengthBonus());
  return findBestTeam(goal, pool, scoreContext());
}
