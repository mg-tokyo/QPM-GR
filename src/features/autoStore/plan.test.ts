import { describe, expect, it, vi } from 'vitest';

vi.mock('../../catalogs/shopEligibility', () => ({ getShopFacingCatalogEntry: () => null }));
vi.mock('../../utils/storage', () => ({ storage: { get: (_k: string, d: unknown = null) => d, set: () => {} } }));

import {
  TAKE_OUT_WINDOW_MS, createPlannerMemory, noteRefused, planPass, takeSnapshot,
  type PlanContext, type Snapshot,
} from './plan';
import type { AutoStoreSettings } from './settings';

type Item = Record<string, unknown>;
const seed = (species: string, quantity: number): Item => ({ itemType: 'Seed', species, quantity });
const tool = (toolId: string, quantity: number): Item => ({ itemType: 'Tool', toolId, quantity });
const decor = (decorId: string, quantity: number): Item => ({ itemType: 'Decor', decorId, quantity });

interface InvShape { bag: Item[]; silo?: Item[]; shack?: Item[]; shed?: Item[]; ring?: Item[] }
function snap({ bag, silo = [], shack = [], shed = [], ring = [] }: InvShape): Snapshot {
  const s = takeSnapshot({
    items: bag,
    storages: [{ decorId: 'SeedSilo', items: silo }, { decorId: 'ToolShack', items: shack }, { decorId: 'DecorShed', items: shed }],
    toolRing: ring,
  });
  if (!s) throw new Error('snapshot');
  return s;
}

const SETTINGS: AutoStoreSettings = { enabled: true, storages: {}, keep: [] };
function ctx(over: Partial<PlanContext> = {}): PlanContext {
  return {
    nowMs: 10_000, settings: SETTINGS, favourites: new Set(), heldItemId: null,
    isClaimed: () => false, capOf: (ref) => (ref.itemType === 'Tool' ? 99 : null), ...over,
  };
}

const silo = [seed('Carrot', 500)];

describe('autoStore planPass (GRD-2.2)', () => {
  it('first snapshot is a baseline only', () => {
    expect(planPass(null, snap({ bag: [seed('Carrot', 5)], silo }), createPlannerMemory(), ctx())).toEqual({ moves: [], skips: [] });
  });

  it('an arrival is stored: only the rise, into the storage that holds the stack (PD1, D2)', () => {
    const prev = snap({ bag: [seed('Carrot', 3)], silo });
    const now = snap({ bag: [seed('Carrot', 5)], silo });
    const { moves, skips } = planPass(prev, now, createPlannerMemory(), ctx());
    expect(skips).toEqual([]);
    expect(moves).toEqual([{ key: 'Seed:Carrot', itemType: 'Seed', itemId: 'Carrot', storageId: 'SeedSilo', quantity: 2, rise: 2 }]);
  });

  it('a new stack from nothing counts its whole quantity; decor goes to the shed', () => {
    const prev = snap({ bag: [], shed: [decor('Bench', 1)] });
    const now = snap({ bag: [decor('Bench', 2)], shed: [decor('Bench', 1)] });
    expect(planPass(prev, now, createPlannerMemory(), ctx()).moves).toMatchObject([{ itemId: 'Bench', storageId: 'DecorShed', quantity: 2 }]);
  });

  it('no change, a drop, or a storage-only change plans nothing', () => {
    const base = snap({ bag: [seed('Carrot', 5)], silo });
    const res = planPass(base, snap({ bag: [seed('Carrot', 4)], silo: [seed('Carrot', 501)] }), createPlannerMemory(), ctx());
    expect(res).toEqual({ moves: [], skips: [] });
  });

  it('a take-out in the same pass is not bounced back (D1)', () => {
    const prev = snap({ bag: [], silo });
    const now = snap({ bag: [seed('Carrot', 500)], silo: [] });
    const res = planPass(prev, now, createPlannerMemory(), ctx());
    expect(res.moves).toEqual([]);
    expect(res.skips).toMatchObject([{ key: 'Seed:Carrot', reason: 'takenOut' }]);
  });

  it('a partial take-out seen one pass before the bag rise is still a take-out inside the window, not after it', () => {
    const memory = createPlannerMemory();
    const a = snap({ bag: [seed('Carrot', 1)], silo });
    const b = snap({ bag: [seed('Carrot', 1)], silo: [seed('Carrot', 400)] });
    const c = snap({ bag: [seed('Carrot', 101)], silo: [seed('Carrot', 400)] });
    planPass(a, b, memory, ctx({ nowMs: 10_000 }));
    expect(planPass(b, c, memory, ctx({ nowMs: 10_000 + TAKE_OUT_WINDOW_MS })).skips).toMatchObject([{ reason: 'takenOut' }]);
    const d = snap({ bag: [seed('Carrot', 102)], silo: [seed('Carrot', 400)] });
    expect(planPass(c, d, memory, ctx({ nowMs: 10_000 + TAKE_OUT_WINDOW_MS + 1 })).moves).toMatchObject([{ quantity: 1 }]);
  });

  it('no stack in any storage → noStack (top up only)', () => {
    const res = planPass(snap({ bag: [] }), snap({ bag: [seed('Daffodil', 2)] }), createPlannerMemory(), ctx());
    expect(res.skips).toMatchObject([{ reason: 'noStack', storageId: null }]);
  });

  it.each([
    ['storageOff', { settings: { ...SETTINGS, storages: { SeedSilo: false } } }],
    ['keep', { settings: { ...SETTINGS, keep: ['Seed:Carrot'] } }],
    ['favourite', { favourites: new Set(['Carrot']) }],
    ['held', { heldItemId: 'Carrot' }],
    ['claimed', { isClaimed: (r: { itemId: string }) => r.itemId === 'Carrot' }],
  ] as const)('skips with %s', (reason, over) => {
    const res = planPass(snap({ bag: [seed('Carrot', 1)], silo }), snap({ bag: [seed('Carrot', 3)], silo }), createPlannerMemory(), ctx(over));
    expect(res.moves).toEqual([]);
    expect(res.skips).toMatchObject([{ key: 'Seed:Carrot', reason, rise: 2 }]);
  });

  it('a switch off for one storage leaves the others on', () => {
    const settings = { ...SETTINGS, storages: { ToolShack: false } };
    const res = planPass(snap({ bag: [], silo }), snap({ bag: [seed('Carrot', 1)], silo }), createPlannerMemory(), ctx({ settings }));
    expect(res.moves).toHaveLength(1);
  });

  it('a Tool Pouch pin is skipped', () => {
    const shack = [tool('WateringCan', 10)];
    const ring = [{ itemType: 'Tool', id: 'WateringCan' }];
    const res = planPass(snap({ bag: [tool('WateringCan', 1)], shack, ring }), snap({ bag: [tool('WateringCan', 2)], shack, ring }), createPlannerMemory(), ctx());
    expect(res.skips).toMatchObject([{ reason: 'pinned' }]);
  });

  it('unique items (own id: crystals) are never considered', () => {
    const shack = [tool('Crystal', 5)];
    const crystal = { itemType: 'Tool', toolId: 'Crystal', id: 'c-1', remainingActiveSeconds: 60 };
    const res = planPass(snap({ bag: [], shack }), snap({ bag: [crystal], shack }), createPlannerMemory(), ctx());
    expect(res).toEqual({ moves: [], skips: [] });
  });

  it('tool cap clamps the amount, then skips as full at 0 room', () => {
    const prev = snap({ bag: [], shack: [tool('WateringCan', 97)] });
    const clamp = planPass(prev, snap({ bag: [tool('WateringCan', 5)], shack: [tool('WateringCan', 97)] }), createPlannerMemory(), ctx());
    expect(clamp.moves).toMatchObject([{ quantity: 2, rise: 5 }]);
    const fullPrev = snap({ bag: [], shack: [tool('WateringCan', 99)] });
    const full = planPass(fullPrev, snap({ bag: [tool('WateringCan', 1)], shack: [tool('WateringCan', 99)] }), createPlannerMemory(), ctx());
    expect(full.moves).toEqual([]);
    expect(full.skips).toMatchObject([{ reason: 'full', storageId: 'ToolShack' }]);
  });

  it('a refused key stays blocked until its bag or storage count changes', () => {
    const memory = createPlannerMemory();
    const prev = snap({ bag: [seed('Carrot', 1)], silo });
    const now = snap({ bag: [seed('Carrot', 3)], silo });
    noteRefused(memory, 'Seed:Carrot', now);
    expect(planPass(prev, now, memory, ctx()).skips).toMatchObject([{ reason: 'blocked' }]);
    const later = snap({ bag: [seed('Carrot', 4)], silo });
    expect(planPass(now, later, memory, ctx()).moves).toMatchObject([{ quantity: 1 }]);
    expect(memory.blocked.size).toBe(0);
  });

  it('takeSnapshot: null before the inventory loads; older storage ids accepted', () => {
    expect(takeSnapshot(undefined)).toBeNull();
    expect(takeSnapshot({ storages: [] })).toBeNull();
    const s = takeSnapshot({ items: [], storages: [{ storageId: 'SeedSilo', items: silo }] });
    expect(s?.storages.get('SeedSilo')?.get('Seed:Carrot')).toBe(500);
  });
});
