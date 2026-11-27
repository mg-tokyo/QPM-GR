import { describe, expect, it, vi } from 'vitest';

vi.mock('../../catalogs/gameCatalogs', () => ({ areCatalogsReady: () => true, getPetMaxScale: () => null }));
vi.mock('../../core/gameState', () => ({ isGameStateReady: () => false, readSync: () => null, subscribe: () => () => {} }));
vi.mock('../garden/cropMaxSize', () => ({ MAX_CROP_SIZE: 100, MAX_WEIGHT_VARIANT: 'Max Weight' }));
vi.mock('./unlogged', () => ({ NORMAL_VARIANT: 'Normal' }));

const { isJournalSubjectRipe, listJournalSubjects } = await import('./photoSubjects');

const maxScale = (species: string): number | null => (species === 'Bee' ? 2 : null);
const journal = {
  produce: { Carrot: { variantsLogged: [{ variant: 'Normal' }, { variant: 'Gold' }] } },
  pets: { Bee: { variantsLogged: [{ variant: 'Normal' }], abilitiesLogged: [{ ability: 'ProduceScaleBoost' }] } },
};
const decor = (decorId: string) => ({ objectType: 'decor', decorId });
const slot = (over: Record<string, unknown>) => ({ species: 'Carrot', slotId: 0, size: 50, mutations: [], endTime: 1000, ...over });
const bee = (over: Record<string, unknown>) => ({ id: 'pet-1', petSpecies: 'Bee', mutations: [], targetScale: 1, abilities: ['ProduceScaleBoost'], ...over });

const list = (data: Record<string, unknown>) => listJournalSubjects({ journal, ...data }, maxScale);

describe('listJournalSubjects (DAT-1.2)', () => {
  it('lists garden crops with something new, ripe or not, and skips ones with nothing new', () => {
    const subjects = list({
      garden: {
        tileObjects: {
          4: { objectType: 'plant', slots: [slot({ mutations: ['Rainbow'] }), slot({ slotId: 1, endTime: 9e15 }), slot({ slotId: 2, mutations: ['Gold'] })] },
          7: { objectType: 'plant', slots: [slot({ size: 100, mutations: ['Gold'] })] },
        },
        boardwalkTileObjects: {},
      },
    });
    expect(subjects.map((s) => [s.target, s.newVariants])).toEqual([
      [{ kind: 'growSlot', slot: 4, slotsIndex: 0 }, ['Rainbow']],
      [{ kind: 'growSlot', slot: 7, slotsIndex: 0 }, ['Max Weight']],
    ]);
    const unripe = list({ garden: { tileObjects: { 1: { objectType: 'plant', slots: [slot({ species: 'Tulip', endTime: 5000 })] } } } })[0]!;
    expect(unripe.newVariants).toEqual(['Normal']);
    expect(isJournalSubjectRipe(unripe, 4999)).toBe(false);
    expect(isJournalSubjectRipe(unripe, 5000)).toBe(true);
  });

  it('lists displayed crops on either surface', () => {
    const subjects = list({
      garden: { tileObjects: {}, boardwalkTileObjects: { 3: { ...decor('CropStand'), mountedCrop: { id: 'c1', species: 'Carrot', size: 10, mutations: ['Frozen'] } } } },
    });
    expect(subjects).toEqual([expect.objectContaining({
      kind: 'displayedCrop', target: { kind: 'displayedCrop', tileType: 'Boardwalk', localTileIndex: 3, cropId: 'c1' }, newVariants: ['Frozen'],
    })]);
  });

  it('lists active pets by variant, max scale or a new ability; skips fully logged pets', () => {
    const subjects = list({ petSlots: [bee({}), bee({ id: 'p2', targetScale: 2 }), bee({ id: 'p3', abilities: ['GoldGranter'] }), bee({ id: 'p4', mutations: ['Gold'] })] });
    expect(subjects.map((s) => [s.target, s.newVariants, s.newAbilities])).toEqual([
      [{ kind: 'petSlot', petId: 'p2' }, ['Max Weight'], undefined],
      [{ kind: 'petSlot', petId: 'p3' }, [], ['GoldGranter']],
      [{ kind: 'petSlot', petId: 'p4' }, ['Gold'], undefined],
    ]);
    expect(subjects[0]?.journalType).toBe('pets');
  });

  it('lists Hutch pets and trough crops only while their building is placed', () => {
    const storages = [
      { decorId: 'PetHutch', items: [{ ...bee({ id: 'h1', mutations: ['Rainbow'] }), itemType: 'Pet' }] },
      { decorId: 'FeedingTrough', items: [{ id: 't1', itemType: 'Produce', species: 'Lily', size: 1, mutations: [] }] },
    ];
    const without = list({ garden: { tileObjects: {}, boardwalkTileObjects: {} }, inventory: { items: [], storages } });
    expect(without).toEqual([]);
    const placed = list({ garden: { tileObjects: { 1: decor('PetHutch') }, boardwalkTileObjects: { 2: decor('FeedingTrough') } }, inventory: { items: [], storages } });
    expect(placed.map((s) => [s.kind, s.target])).toEqual([
      ['hutchPet', { kind: 'inventoryItem', itemId: 'h1' }],
      ['troughCrop', { kind: 'inventoryItem', itemId: 't1' }],
    ]);
  });

  it('lists bag crops, bag pets and potted crops', () => {
    const subjects = list({
      inventory: {
        storages: [],
        items: [
          { id: 'b1', itemType: 'Produce', species: 'Carrot', size: 20, mutations: ['Wet'] },
          { id: 'b2', itemType: 'Produce', species: 'Carrot', size: 20, mutations: [] },
          { ...bee({ id: 'b3', mutations: ['Frozen'] }), itemType: 'Pet' },
          { id: 'pot', itemType: 'Plant', slots: [slot({ slotId: 2, species: 'Tulip', endTime: 77 })] },
          { id: 's1', itemType: 'Seed', species: 'Carrot' },
        ],
      },
    });
    expect(subjects.map((s) => [s.kind, s.target, s.ripeAtMs])).toEqual([
      ['bagItem', { kind: 'inventoryItem', itemId: 'b1' }, undefined],
      ['bagItem', { kind: 'inventoryItem', itemId: 'b3' }, undefined],
      ['pottedCrop', { kind: 'pottedCrop', itemId: 'pot', slotId: 2 }, 77],
    ]);
  });

  it('returns nothing for missing data and treats an unknown pet max scale as not at max', () => {
    expect(listJournalSubjects(null, maxScale)).toEqual([]);
    expect(list({ petSlots: [bee({ id: 'x', petSpecies: 'Worm', targetScale: 9 })] })[0]?.newVariants).toEqual(['Normal']);
  });
});
