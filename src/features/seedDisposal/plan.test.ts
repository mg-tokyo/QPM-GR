import { describe, expect, it, vi } from 'vitest';

vi.mock('../../catalogs/shopEligibility', () => ({ getShopFacingCatalogEntry: () => null }));

import { bagSeedCount, planDisposal, readSeedRows } from './plan';

type Item = Record<string, unknown>;
const seed = (species: string, quantity: number): Item => ({ itemType: 'Seed', species, quantity });
const produce = (species: string): Item => ({ itemType: 'Produce', species, id: `crop-${species}`, scale: 1 });

function inventory(bag: Item[], silo: Item[] = []): Item {
  return { items: bag, storages: [{ decorId: 'SeedSilo', items: silo }, { decorId: 'ToolShack', items: [] }] };
}

const ctx = (favourites: string[] = [], full = false) => ({ favourites: new Set(favourites), isBagFull: () => full });

describe('readSeedRows', () => {
  it('counts seed stacks only, bag and storage, and names the storage', () => {
    const inv = inventory([seed('Carrot', 3), produce('Carrot'), produce('Carrot')], [seed('Carrot', 50), seed('Aloe', 7)]);
    expect(readSeedRows(inv, new Set())).toEqual([
      { species: 'Carrot', bag: 3, stored: 50, storageId: 'SeedSilo' },
      { species: 'Aloe', bag: 0, stored: 7, storageId: 'SeedSilo' },
    ]);
    expect(bagSeedCount(inv, 'Carrot')).toBe(3);
  });

  it('leaves favourited species out', () => {
    const inv = inventory([seed('Carrot', 3)], [seed('Aloe', 7)]);
    expect(readSeedRows(inv, new Set(['Carrot'])).map((r) => r.species)).toEqual(['Aloe']);
  });

  it('reads nothing from a missing inventory', () => {
    expect(readSeedRows(null, new Set())).toEqual([]);
    expect(bagSeedCount(undefined, 'Carrot')).toBe(0);
  });
});

describe('planDisposal', () => {
  const rows = readSeedRows(inventory([seed('Carrot', 1)], [seed('Carrot', 20), seed('Aloe', 4)]), new Set());

  it('pulls only the amount the bag lacks', () => {
    const plan = planDisposal(rows, { Carrot: 2 }, ctx());
    expect(plan.steps).toEqual([{ species: 'Carrot', amount: 2, pull: 1, storageId: 'SeedSilo' }]);
    expect(plan.total).toBe(2);
  });

  it('pulls nothing when the bag holds enough', () => {
    expect(planDisposal(rows, { Carrot: 1 }, ctx()).steps).toEqual([{ species: 'Carrot', amount: 1, pull: 0, storageId: null }]);
  });

  it('caps at bag + storage and floors amounts; zero or bad amounts are ignored', () => {
    const plan = planDisposal(rows, { Carrot: 99.7, Aloe: 0, Kiwi: Number.NaN }, ctx());
    expect(plan.steps).toEqual([{ species: 'Carrot', amount: 21, pull: 20, storageId: 'SeedSilo' }]);
    expect(plan.skips).toEqual([]);
  });

  it('skips favourites and species not owned', () => {
    const plan = planDisposal(rows, { Carrot: 1, Kiwi: 2 }, ctx(['Carrot']));
    expect(plan.steps).toEqual([]);
    expect(plan.skips).toEqual([{ species: 'Carrot', reason: 'favourite' }, { species: 'Kiwi', reason: 'notOwned' }]);
  });

  it('refuses a pull that needs a new bag slot when the bag is full', () => {
    const plan = planDisposal(rows, { Aloe: 2, Carrot: 3 }, ctx([], true));
    expect(plan.skips).toEqual([{ species: 'Aloe', reason: 'bagFull' }]);
    expect(plan.steps).toEqual([{ species: 'Carrot', amount: 3, pull: 2, storageId: 'SeedSilo' }]);
  });
});
