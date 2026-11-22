import { describe, expect, it } from 'vitest';
import { keepCandidates, parseKeepEntry } from './keep';
import { takeSnapshot } from './plan';

const inventory = {
  items: [
    { itemType: 'Seed', species: 'Carrot', quantity: 2 },
    { itemType: 'Tool', toolId: 'Shovel', quantity: 1 },
    { itemType: 'Produce', id: 'crop-1', species: 'Carrot' },
  ],
  storages: [
    { decorId: 'SeedSilo', items: [{ itemType: 'Seed', species: 'Carrot', quantity: 9 }, { itemType: 'Seed', species: 'Aloe', quantity: 1 }] },
    { decorId: 'PetHutch', items: [{ itemType: 'Pet', id: 'pet-1' }] },
    { decorId: 'ToolShack', items: [{ itemType: 'Tool', toolId: 'WateringCan', quantity: 3 }] },
  ],
};

describe('keepCandidates (GRD-2.5)', () => {
  it('lists every storage-held stack per storage, flags the ones in the bag, skips storages without stacks', () => {
    const snapshot = takeSnapshot(inventory);
    expect(snapshot).not.toBeNull();
    const out = keepCandidates(snapshot!);
    expect([...out.keys()]).toEqual(['SeedSilo', 'ToolShack']);
    expect(out.get('SeedSilo')).toEqual([
      { itemType: 'Seed', itemId: 'Carrot', key: 'Seed:Carrot', inBag: true },
      { itemType: 'Seed', itemId: 'Aloe', key: 'Seed:Aloe', inBag: false },
    ]);
    expect(out.get('ToolShack')).toEqual([{ itemType: 'Tool', itemId: 'WateringCan', key: 'Tool:WateringCan', inBag: false }]);
  });

  it('bag-only stacks are not candidates', () => {
    const out = keepCandidates(takeSnapshot(inventory)!);
    const keys = [...out.values()].flat().map(c => c.key);
    expect(keys).not.toContain('Tool:Shovel');
  });
});

describe('parseKeepEntry (GRD-2.5)', () => {
  it('round-trips refKey, splitting on the first colon only', () => {
    expect(parseKeepEntry('Seed:Carrot')).toEqual({ itemType: 'Seed', itemId: 'Carrot' });
    expect(parseKeepEntry('Decor:Odd:Id')).toEqual({ itemType: 'Decor', itemId: 'Odd:Id' });
  });

  it('refuses entries without both parts', () => {
    expect(parseKeepEntry('Seed:')).toBeNull();
    expect(parseKeepEntry(':Carrot')).toBeNull();
    expect(parseKeepEntry('nocolon')).toBeNull();
  });
});
