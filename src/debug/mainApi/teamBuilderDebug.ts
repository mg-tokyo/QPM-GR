import { buildGoalTeam, buildGoalTeams, listGoals } from '../../features/pets/teamBuilder';
import type { BuildOptions, GoalKey, TeamResult } from '../../features/pets/teamBuilder';
import { getHungerDrain, getHungerDrainSnapshot } from '../../features/pets/hungerDrain';

const ROUND = 1e4;

function round(n: number): number {
  return Math.round(n * ROUND) / ROUND;
}

function describe(result: TeamResult | null) {
  if (!result) return null;
  return {
    goal: result.goal,
    value: round(result.score.value),
    tiebreak: result.score.tiebreak.map(round),
    ...(result.score.pityTrimmed !== undefined ? { pityTrimmed: result.score.pityTrimmed } : {}),
    helpersConsidered: result.helpersConsidered,
    combosScored: result.combosScored,
    ...(result.weatherGated.length > 0 ? { weatherGated: result.weatherGated } : {}),
    pets: result.pets.map((p) => ({
      itemId: p.itemId,
      name: p.name,
      species: p.species,
      location: p.location,
      strength: p.strength,
      abilities: p.abilities.map((a) => ({
        id: a.id,
        family: a.family,
        trigger: a.trigger,
        chancePct: round(a.chance * 100),
        effect: round(a.effect),
        ...(a.trigger === 'continuous' ? { perHour: round(a.perHour) } : {}),
        ...(a.weatherGated ? { weatherGated: a.requiredWeather ?? true } : {}),
      })),
    })),
  };
}

async function best(key: GoalKey, options: BuildOptions = {}) {
  return describe(await buildGoalTeam(key, options));
}

async function all(options: BuildOptions = {}) {
  const snapshot = await buildGoalTeams(options);
  const teams: Record<string, ReturnType<typeof describe>> = {};
  for (const [key, result] of Object.entries(snapshot.teams)) teams[key] = describe(result ?? null);
  return {
    pool: snapshot.pool,
    pressedTotal: snapshot.pressedTotal,
    atMax: snapshot.atMax,
    crystalBonus: snapshot.crystalBonus,
    teams,
  };
}

/** QPM_DEBUG_API.teamBuilder: read-only goal teams (PET-1.1 act goals, PET-1.2 leave-out goals); hungerDrain: PET-1.3 learner. */
export const teamBuilderDebugApi = {
  teamBuilder: { goals: listGoals, best, all },
  hungerDrain: { snapshot: getHungerDrainSnapshot, get: getHungerDrain },
};
