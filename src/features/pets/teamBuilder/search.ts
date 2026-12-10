import { familyContributions } from './score';
import type { GoalDefinition, GoalScore, PetInput, ScoreContext, TeamResult, WeatherGatedAbility } from './types';

const TEAM_SIZE = 3;
const TOP_HELPERS = 40;
const TOP_PER_FAMILY = 3;
const EPSILON = 1e-9;

interface Scored {
  pets: PetInput[];
  score: GoalScore;
}

function sortKey(pets: readonly PetInput[]): string {
  return pets.map((p) => p.key).sort().join('|');
}

/** Negative when `a` is the better team: value, goal tie-breaks, pets already out, XP, then stable key. */
export function compareTeams(a: Scored, b: Scored): number {
  const dv = b.score.value - a.score.value;
  if (Math.abs(dv) > EPSILON) return dv;
  const len = Math.max(a.score.tiebreak.length, b.score.tiebreak.length);
  for (let i = 0; i < len; i++) {
    const d = (b.score.tiebreak[i] ?? 0) - (a.score.tiebreak[i] ?? 0);
    if (Math.abs(d) > EPSILON) return d;
  }
  const active = (s: Scored): number => s.pets.filter((p) => p.location === 'active').length;
  const da = active(b) - active(a);
  if (da !== 0) return da;
  const xp = (s: Scored): number => s.pets.reduce((sum, p) => sum + p.xp, 0);
  const dx = xp(b) - xp(a);
  if (dx !== 0) return dx;
  const ka = sortKey(a.pets);
  const kb = sortKey(b.pets);
  return ka < kb ? -1 : ka > kb ? 1 : 0;
}

/**
 * Helpers = top 40 pets by solo score ∪ the top 3 carriers of each family in the recipe,
 * so a family only weak pets carry (one pressed ability) is never cut.
 */
export function selectHelpers(goal: GoalDefinition, pets: readonly PetInput[], ctx: ScoreContext): PetInput[] {
  const contributions = new Map<string, Map<string, number>>();
  const relevant: PetInput[] = [];
  for (const pet of pets) {
    const byFamily = familyContributions(pet, goal.recipe);
    if (byFamily.size === 0) continue;
    contributions.set(pet.key, byFamily);
    relevant.push(pet);
  }

  const solo = relevant
    .map((pet) => ({ pets: [pet], score: goal.score([pet], ctx) }))
    .sort(compareTeams);
  const chosen = new Map<string, PetInput>();
  for (const s of solo.slice(0, TOP_HELPERS)) {
    const pet = s.pets[0];
    if (pet) chosen.set(pet.key, pet);
  }

  const contributionOf = (pet: PetInput, family: string): number => contributions.get(pet.key)?.get(family) ?? 0;
  const families = new Set<string>();
  for (const byFamily of contributions.values()) for (const f of byFamily.keys()) families.add(f);
  for (const family of families) {
    const carriers = relevant
      .filter((p) => contributionOf(p, family) > 0)
      .sort((a, b) => contributionOf(b, family) - contributionOf(a, family));
    for (const pet of carriers.slice(0, TOP_PER_FAMILY)) chosen.set(pet.key, pet);
  }
  return [...chosen.values()];
}

function* teamsOf(helpers: readonly PetInput[]): Generator<PetInput[]> {
  if (helpers.length <= TEAM_SIZE) {
    yield [...helpers];
    return;
  }
  for (let i = 0; i < helpers.length; i++) {
    for (let j = i + 1; j < helpers.length; j++) {
      for (let k = j + 1; k < helpers.length; k++) {
        const a = helpers[i];
        const b = helpers[j];
        const c = helpers[k];
        if (a && b && c) yield [a, b, c];
      }
    }
  }
}

/** Every 3-combination of the helpers; fewer than three helpers form the only team. */
export function findBestTeam(goal: GoalDefinition, pets: readonly PetInput[], ctx: ScoreContext): TeamResult | null {
  const helpers = selectHelpers(goal, pets, ctx);
  if (helpers.length === 0) return null;

  let winner: Scored | null = null;
  let combos = 0;
  for (const team of teamsOf(helpers)) {
    combos += 1;
    const candidate: Scored = { pets: team, score: goal.score(team, ctx) };
    if (winner === null || compareTeams(candidate, winner) < 0) winner = candidate;
  }
  if (winner === null) return null;
  return {
    goal: goal.key,
    pets: winner.pets,
    score: winner.score,
    helpersConsidered: helpers.length,
    combosScored: combos,
    weatherGated: weatherGatedIn(goal, winner.pets),
  };
}

/** Abilities of the team in the goal's families that only work in one weather: listed, never scored. */
export function weatherGatedIn(goal: GoalDefinition, team: readonly PetInput[]): WeatherGatedAbility[] {
  const out: WeatherGatedAbility[] = [];
  for (const pet of team) {
    for (const a of pet.abilities) {
      if (!a.weatherGated) continue;
      if (!goal.recipe.some((r) => r.trigger === a.trigger && (r.family === null || r.family === a.family))) continue;
      out.push({ petKey: pet.key, abilityId: a.id, requiredWeather: a.requiredWeather ?? null });
    }
  }
  return out;
}
