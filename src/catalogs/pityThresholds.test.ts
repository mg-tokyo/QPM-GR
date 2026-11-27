import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RarePatchPair } from './logic/rarePatchPairsCatalog';

let pairs: readonly RarePatchPair[] | null = null;

vi.mock('./logic/rarePatchPairsCatalog', () => ({ getRarePatchPairs: () => pairs }));
vi.mock('./gameCatalogs', () => ({
  getAllEggTypes: () => [],
  getAllItems: () => [],
  getEggSpawnWeights: () => ({}),
  getEggSpeciesPityThresholds: () => ({}),
  getEggType: () => null,
  getMutation: () => null,
  getPlantSpecies: () => ({}),
}));
vi.mock('./shopEligibility', () => ({ getToolSpawnWeights: () => ({}) }));

const { getPityOutcomes, getPityRarePatchPairs, isRareVariantSpecies, pityBucketFor, rarePatchVariantFor } = await import('./pityThresholds');

const GAME_PAIRS: RarePatchPair[] = [
  { patch: 'Daisy', rare: 'PurpleDaisy' },
  { patch: 'Clover', rare: 'FourLeafClover' },
  { patch: 'Snowdrop', rare: 'SnowdropDouble' },
  { patch: 'Cattail', rare: 'VariegatedCattail' },
  { patch: 'Emberbloom', rare: 'Embercrown' },
  { patch: 'Foxfire', rare: 'Witchfire' },
];

const variantOf = (species: string): string | undefined =>
  getPityOutcomes({ kind: 'seed', id: species }).find((o) => o.roll === 'variant')?.outcomeId;

beforeEach(() => { pairs = null; });

describe('pity rare patch pairs (DAT-8 T1)', () => {
  it('falls back to the literal while the game table is unparsed', () => {
    expect(variantOf('Daisy')).toBe('PurpleDaisy');
    expect(variantOf('Emberbloom')).toBeUndefined();
    expect(rarePatchVariantFor('Foxfire')).toBeUndefined();
    expect(pityBucketFor('PurpleDaisy')).toBe('Daisy');
    expect(isRareVariantSpecies('Embercrown')).toBe(false);
  });

  it('uses all six game pairs once parsed', () => {
    pairs = GAME_PAIRS;
    expect(variantOf('Emberbloom')).toBe('Embercrown');
    expect(variantOf('Foxfire')).toBe('Witchfire');
    expect(variantOf('Cattail')).toBe('VariegatedCattail');
    expect(pityBucketFor('Witchfire')).toBe('Foxfire');
    expect(isRareVariantSpecies('Embercrown')).toBe(true);
    expect(pityBucketFor('Emberbloom')).toBe('Emberbloom');
    expect(getPityRarePatchPairs()).toHaveLength(6);
  });

  it('lists the literal pairs for the reference while unparsed', () => {
    expect(getPityRarePatchPairs().map((p) => p.patch)).toEqual(['Daisy', 'Clover', 'Snowdrop', 'Cattail']);
  });

  it('keeps literal rare crops bucketed when the game table drops a pair', () => {
    pairs = [{ patch: 'Emberbloom', rare: 'Embercrown' }];
    expect(variantOf('Daisy')).toBeUndefined();
    expect(pityBucketFor('PurpleDaisy')).toBe('Daisy');
    expect(isRareVariantSpecies('PurpleDaisy')).toBe(true);
    expect(pityBucketFor('Embercrown')).toBe('Emberbloom');
  });
});
