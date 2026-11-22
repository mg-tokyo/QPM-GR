import { describe, expect, it } from 'vitest';
import type { WalkedSlot } from '../../garden/slotWalk';
import type { LockerConfig } from '../types';
import { planGameLocks, slotLockId, type GameLockPlanInput } from './plan';

const config = (over: Partial<LockerConfig> = {}): LockerConfig => ({
  enabled: true,
  inventoryReserve: { enabled: true, minFreeSlots: 50 },
  hatchLock: false, eggLocks: {}, plantLocks: {}, mutationLocks: {}, harvestLock: false,
  decorPickupLock: false, decorLocks: {}, sellAllCropsLock: false, cropSellLocks: {}, petSellGuard: false,
  harvestFilter: {
    filterMode: 'LOCK', scaleLockMode: 'NONE', minScalePct: 50, maxScalePct: 100,
    colorGold: false, colorRainbow: false, colorNormal: false, weatherMode: 'ANY', weatherTags: [], weatherRecipes: [],
  },
  cropOverrides: {},
  gameLockSync: true,
  ...over,
});

const slot = (over: Partial<WalkedSlot> = {}): WalkedSlot => ({
  tileKey: 'g:12', slotId: 0, startTime: 1000, species: 'Carrot', baseSpecies: 'Carrot',
  mutations: [], size: 80, locked: false, ...over,
});

const carrotLocked = config({ plantLocks: { Carrot: true } });
const none = new Set<string>();

function plan(over: Partial<GameLockPlanInput>) {
  return planGameLocks({ slots: [], config: carrotLocked, active: true, owned: none, released: none, pending: none, ...over });
}

describe('planGameLocks (GRD-1.2)', () => {
  it('locks a crop the Locker blocks, with the dirt tile index and the game slotId', () => {
    const p = plan({ slots: [slot({ slotId: 3 }), slot({ tileKey: 'g:13', species: 'Tomato', baseSpecies: 'Tomato' })] });
    expect(p.lock).toEqual([{ id: 'g:12|3|1000', slot: 12, growSlotId: 3 }]);
    expect(p.unlock).toEqual([]);
  });

  it('follows every Locker rule: mutation, size filter, rare variant through its base plant', () => {
    const p = plan({
      config: config({
        mutationLocks: { Gold: true },
        plantLocks: { Starweaver: true },
        harvestFilter: { ...config().harvestFilter, scaleLockMode: 'MINIMUM', minScalePct: 90 },
      }),
      slots: [
        slot({ tileKey: 'g:1', mutations: ['Gold'] }),
        slot({ tileKey: 'g:2', size: 95 }),
        slot({ tileKey: 'g:3', species: 'StarweaverRare', baseSpecies: 'Starweaver' }),
        slot({ tileKey: 'g:4', size: 60 }),
      ],
    });
    expect(p.lock.map((t) => t.slot)).toEqual([1, 2, 3]);
  });

  it('ignores the bag-reserve rule, boardwalk tiles and a crop already padlocked by hand', () => {
    const p = plan({ config: config(), slots: [slot({ tileKey: 'b:2' }), slot({ locked: true })] });
    expect(p).toEqual({ lock: [], unlock: [], owned: [], released: [], handUnlocked: [] });
    expect(plan({ slots: [slot({ tileKey: 'b:2' }), slot({ locked: true })] }).lock).toEqual([]);
  });

  it('unlocks an owned crop that stops matching and keeps it owned until the send lands', () => {
    const s = slot({ locked: true });
    const p = plan({ config: config(), slots: [s], owned: new Set([slotLockId(s)]) });
    expect(p.unlock).toEqual([{ id: slotLockId(s), slot: 12, growSlotId: 0 }]);
    expect(p.owned).toEqual([slotLockId(s)]);
  });

  it('never unlocks a hand-placed padlock, even when nothing blocks the crop', () => {
    const p = plan({ config: config({ enabled: false }), active: false, slots: [slot({ locked: true })] });
    expect(p.unlock).toEqual([]);
  });

  it('switch off or Locker off unlocks every owned padlock', () => {
    const s = slot({ locked: true });
    const owned = new Set([slotLockId(s)]);
    expect(plan({ active: false, slots: [s], owned }).unlock).toHaveLength(1);
    expect(plan({ config: config({ ...carrotLocked, enabled: false }), slots: [s], owned }).unlock).toHaveLength(1);
  });

  it('an owned crop seen unlocked without a QPM send is a hand-unlock: released, no longer owned, not relocked', () => {
    const s = slot();
    const id = slotLockId(s);
    const first = plan({ slots: [s], owned: new Set([id]) });
    expect(first).toEqual({ lock: [], unlock: [], owned: [], released: [id], handUnlocked: [id] });
    const next = plan({ slots: [s], released: new Set(first.released) });
    expect(next.lock).toEqual([]);
    expect(next.released).toEqual([id]);
  });

  it('released clears for a slot whose crop is gone, and an emptied released set relocks', () => {
    const s = slot();
    const id = slotLockId(s);
    expect(plan({ slots: [], released: new Set([id]) }).released).toEqual([]);
    expect(plan({ slots: [s], released: none }).lock.map((t) => t.id)).toEqual([id]);
  });

  it('a replanted crop on the same tile and slot is not owned', () => {
    const old = slot({ locked: true });
    const replant = slot({ startTime: 5000, locked: true });
    const p = plan({ config: config(), slots: [replant], owned: new Set([slotLockId(old)]) });
    expect(p).toEqual({ lock: [], unlock: [], owned: [], released: [], handUnlocked: [] });
  });

  it('leaves a slot with a send in flight exactly as it is', () => {
    const s = slot();
    const id = slotLockId(s);
    const p = plan({ slots: [s], owned: new Set([id]), pending: new Set([id]) });
    expect(p).toEqual({ lock: [], unlock: [], owned: [id], released: [], handUnlocked: [] });
  });
});
