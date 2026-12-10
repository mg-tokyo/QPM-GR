import {
  anyChance,
  fromPercent,
  hatchMutationGain,
  matchesRecipe,
  pick,
  pityTrimmedGain,
  sellChainGain,
  sumChance,
  sumChanceEffect,
  toPercent,
} from './score';
import type { GoalDefinition, GoalKey, GoalScore, PetInput, RecipeEntry } from './types';

const PRESSED_RECIPE: readonly RecipeEntry[] = [{ family: null, trigger: 'playerActivated' }];

function pressedScore(team: readonly PetInput[]): GoalScore {
  const carriers = new Map<string, number>();
  let carrierStrength = 0;
  for (const pet of team) {
    const families = new Set(pet.abilities.filter((a) => matchesRecipe(a, PRESSED_RECIPE)).map((a) => a.family));
    if (families.size > 0) carrierStrength += pet.strength;
    for (const f of families) carriers.set(f, (carriers.get(f) ?? 0) + 1);
  }
  const covered = carriers.size;
  const doubled = [...carriers.values()].filter((n) => n >= 2).length;
  return { value: covered, tiebreak: [doubled, carrierStrength] };
}

// Recipes are QPM-owned (family key + trigger, spec §3); every chance and effect comes from the catalog.
export const ACT_GOALS: readonly GoalDefinition[] = [
  {
    key: 'maxStrHatching',
    group: 'hatching',
    unit: 'maxStrPercentPerHatch',
    recipe: [{ family: 'pethatchsizeboost', trigger: 'hatchEgg' }],
    score: (team) => ({ value: sumChanceEffect(pick(team, 'pethatchsizeboost', 'hatchEgg')), tiebreak: [] }),
  },
  {
    key: 'mutationHatching',
    group: 'hatching',
    unit: 'mutatedPetsPercentPerEgg',
    recipe: [
      { family: 'petmutationboost', trigger: 'hatchEgg' },
      { family: 'doublehatch', trigger: 'hatchEgg' },
    ],
    score: (team, ctx) => {
      const boost = fromPercent(sumChanceEffect(pick(team, 'petmutationboost', 'hatchEgg')));
      const doubleHatch = anyChance(pick(team, 'doublehatch', 'hatchEgg'));
      const gain = pityTrimmedGain(boost, ctx.mutationPity);
      return {
        value: toPercent(hatchMutationGain(doubleHatch, gain)),
        tiebreak: [],
        pityTrimmed: ctx.mutationPity.length > 0,
      };
    },
  },
  {
    key: 'rareHatching',
    group: 'hatching',
    unit: 'extraHatchesPercent',
    recipe: [{ family: 'doublehatch', trigger: 'hatchEgg' }],
    score: (team) => ({ value: toPercent(anyChance(pick(team, 'doublehatch', 'hatchEgg'))), tiebreak: [] }),
  },
  {
    key: 'cropSelling',
    group: 'selling',
    unit: 'coinsPercentPerCrop',
    recipe: [
      { family: 'sellboost', trigger: 'sellAllCrops' },
      { family: 'producerefund', trigger: 'sellAllCrops' },
    ],
    score: (team) => {
      const boost = fromPercent(sumChanceEffect(pick(team, 'sellboost', 'sellAllCrops')));
      const refund = anyChance(pick(team, 'producerefund', 'sellAllCrops'));
      return { value: toPercent(sellChainGain(boost, refund)), tiebreak: [] };
    },
  },
  {
    key: 'petRefund',
    group: 'selling',
    unit: 'eggBackPercentPerSale',
    recipe: [{ family: 'petrefund', trigger: 'sellPet' }],
    score: (team) => ({ value: toPercent(anyChance(pick(team, 'petrefund', 'sellPet'))), tiebreak: [] }),
  },
  {
    key: 'dust',
    group: 'selling',
    unit: 'dustPercentPerSale',
    recipe: [
      { family: 'dustboost', trigger: 'sellPet' },
      { family: 'petrefund', trigger: 'sellPet' },
    ],
    score: (team) => ({
      value: sumChanceEffect(pick(team, 'dustboost', 'sellPet')),
      tiebreak: [anyChance(pick(team, 'petrefund', 'sellPet'))],
    }),
  },
  {
    key: 'harvesting',
    group: 'harvesting',
    unit: 'extraCropsPercentPerHarvest',
    recipe: [{ family: 'doubleharvest', trigger: 'harvest' }],
    score: (team) => ({ value: toPercent(sumChance(pick(team, 'doubleharvest', 'harvest'))), tiebreak: [] }),
  },
  {
    key: 'chargeCapture',
    group: 'pressed',
    unit: 'pressedAbilitiesCovered',
    recipe: PRESSED_RECIPE,
    score: pressedScore,
  },
];

export function getGoalDefinition(key: GoalKey): GoalDefinition | null {
  return ACT_GOALS.find((g) => g.key === key) ?? null;
}
