import type { AbilityTrigger } from '../data/petAbilities/definitions';
import type { PetLocation } from '../optimizer';

export type GoalGroup = 'hatching' | 'selling' | 'harvesting' | 'pressed' | 'leaveOut';

export type ActGoalKey =
  | 'maxStrHatching'
  | 'mutationHatching'
  | 'rareHatching'
  | 'cropSelling'
  | 'petRefund'
  | 'dust'
  | 'harvesting'
  | 'chargeCapture';

/** Generated from the catalog: `leaveOut:<family>`, granters as `leaveOut:granted:<mutation>`. */
export type LeaveOutGoalKey = `leaveOut:${string}`;

export type GoalKey = ActGoalKey | LeaveOutGoalKey;

/** One ability on one pet, with the pet's strength already applied. */
export interface AbilityInput {
  id: string;
  family: string;            // lowercase family key, e.g. "sellboost", "doublehatch", "granted:gold"
  trigger: AbilityTrigger;
  chance: number;            // 0–1 per trigger; 1 when the catalog has no baseProbability
  effect: number;            // catalog parameter × STR/100 (raw when STR does not scale it); 0 for chance-only
  weatherGated: boolean;
  requiredWeather?: string;
  perHour: number;           // continuous only, day-average: effect/h, procs/h when no effect, the effect itself when no chance
}

export interface PetInput {
  key: string;
  itemId: string;
  name: string | null;
  species: string | null;
  location: PetLocation;
  strength: number;          // current or max STR; act goals add the crystal bonus on top (D5)
  xp: number;
  abilities: AbilityInput[];
}

export interface MutationPityOutcome {
  outcomeId: string;
  chance: number;            // 0–1 base chance per hatch
  thresholdPulls: number;    // guaranteed by this pull
}

export interface ScoreContext {
  mutationPity: readonly MutationPityOutcome[];
}

export interface GoalScore {
  value: number;             // in the goal's unit
  tiebreak: number[];        // higher wins, compared in order after `value`
  pityTrimmed?: boolean;
}

export interface RecipeEntry {
  family: string | null;     // null = every family with this trigger
  trigger: AbilityTrigger;
}

export interface GoalDefinition {
  key: GoalKey;
  group: GoalGroup;
  unit: string;              // e.g. "percentPerHatch", "effectPerHour", "procsPerHour"
  recipe: readonly RecipeEntry[];
  sampleAbilityId?: string;  // leave-out goals: an ability of the family, for labels
  score(team: readonly PetInput[], ctx: ScoreContext): GoalScore;
}

export interface WeatherGatedAbility {
  petKey: string;
  abilityId: string;
  requiredWeather: string | null;
}

export interface TeamResult {
  goal: GoalKey;
  pets: PetInput[];
  score: GoalScore;
  helpersConsidered: number;
  combosScored: number;
  weatherGated: WeatherGatedAbility[];   // the team's abilities in the goal's families that only work in one weather
}

export interface BuildOptions {
  atMax?: boolean;
}
