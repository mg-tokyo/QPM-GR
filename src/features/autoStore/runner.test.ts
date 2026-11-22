import { describe, expect, it, vi } from 'vitest';

vi.mock('../../catalogs/shopEligibility', () => ({ getShopFacingCatalogEntry: () => null }));
vi.mock('../../utils/storage', () => ({ storage: { get: (_k: string, d: unknown = null) => d, set: () => {} } }));

import { takeSnapshot, type PlanContext, type PlannedMove, type Snapshot } from './plan';
import {
  AUTO_STORE_SEND_GAP_MS, AUTO_STORE_SETTLE_MS, AUTO_STORE_WAKE_DEBOUNCE_MS, createAutoStoreRunner,
  type AutoStoreSendOutcome,
} from './runner';

type Item = Record<string, unknown>;
const seed = (species: string, quantity: number): Item => ({ itemType: 'Seed', species, quantity });
const tool = (toolId: string, quantity: number): Item => ({ itemType: 'Tool', toolId, quantity });

function snap(bag: Item[], silo: Item[] = [seed('Carrot', 500)], shack: Item[] = []): Snapshot {
  const s = takeSnapshot({ items: bag, storages: [{ decorId: 'SeedSilo', items: silo }, { decorId: 'ToolShack', items: shack }] });
  if (!s) throw new Error('snapshot');
  return s;
}

interface Harness {
  state: { snapshot: Snapshot | null; enabled: boolean; claimed: boolean; held: string | null };
  sends: { itemId: string; storageId: string; quantity: number }[];
  sleeps: number[];
  scheduled: number[];
  waits: number[];
  outcome: (move: PlannedMove, quantity: number) => AutoStoreSendOutcome;
  waitResult: boolean;
  runner: ReturnType<typeof createAutoStoreRunner>;
  /** Fire the pending debounce and let the pass finish. */
  pass(): Promise<void>;
}

const flush = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 0); });

function harness(initial: Snapshot): Harness {
  let pending: (() => void) | null = null;
  const h = {
    state: { snapshot: initial as Snapshot | null, enabled: true, claimed: false, held: null as string | null },
    sends: [] as Harness['sends'],
    sleeps: [] as number[],
    scheduled: [] as number[],
    waits: [] as number[],
    outcome: ((): AutoStoreSendOutcome => 'ok') as Harness['outcome'],
    waitResult: false,
  } as Harness;
  h.runner = createAutoStoreRunner({
    readSnapshot: () => h.state.snapshot,
    isEnabled: () => h.state.enabled,
    context: (nowMs): PlanContext => ({
      nowMs, settings: { enabled: h.state.enabled, storages: {}, keep: [] }, favourites: new Set(),
      heldItemId: h.state.held, isClaimed: () => h.state.claimed, capOf: (ref) => (ref.itemType === 'Tool' ? 99 : null),
    }),
    send: (move, quantity) => {
      h.sends.push({ itemId: move.itemId, storageId: move.storageId, quantity });
      return Promise.resolve(h.outcome(move, quantity));
    },
    waitFor: (_check, ms) => { h.waits.push(ms); return Promise.resolve(h.waitResult); },
    sleep: (ms) => { h.sleeps.push(ms); return Promise.resolve(); },
    schedule: (ms, fn) => { h.scheduled.push(ms); pending = fn; return () => { pending = null; }; },
    now: () => 10_000,
  });
  h.pass = async () => {
    h.runner.wake();
    const fn = pending;
    pending = null;
    fn?.();
    await flush();
  };
  return h;
}

/** Runner with its baseline taken on `base`, then the bag changed to `now`. */
async function arrived(base: Snapshot, now: Snapshot): Promise<Harness> {
  const h = harness(base);
  await h.pass();
  h.state.snapshot = now;
  return h;
}

describe('autoStore runner (GRD-2.3)', () => {
  it('first pass is a baseline; an arrival sends only its amount after the 800 ms debounce', async () => {
    const h = await arrived(snap([seed('Carrot', 1)]), snap([seed('Carrot', 3)]));
    expect(h.sends).toEqual([]);
    await h.pass();
    expect(h.scheduled).toEqual([AUTO_STORE_WAKE_DEBOUNCE_MS, AUTO_STORE_WAKE_DEBOUNCE_MS]);
    expect(h.sends).toEqual([{ itemId: 'Carrot', storageId: 'SeedSilo', quantity: 2 }]);
    expect(h.runner.lastAction()).toMatchObject({ kind: 'stored', itemId: 'Carrot', storageId: 'SeedSilo', count: 2 });
    expect(h.runner.status().lastPass).toMatchObject({ planned: 1, sent: 1, stored: 1 });
  });

  it('switched off: nothing is sent and the baseline is dropped', async () => {
    const h = await arrived(snap([]), snap([seed('Carrot', 2)]));
    h.state.enabled = false;
    await h.pass();
    expect(h.sends).toEqual([]);
    expect(h.runner.status().baseline).toBe(false);
  });

  it('several arrivals go one at a time, 200 ms apart', async () => {
    const shack = [tool('Shovel', 1)];
    const h = await arrived(snap([], undefined, shack), snap([seed('Carrot', 1), tool('Shovel', 2)], undefined, shack));
    await h.pass();
    expect(h.sends.map((s) => s.itemId)).toEqual(['Carrot', 'Shovel']);
    expect(h.sleeps).toEqual([AUTO_STORE_SEND_GAP_MS]);
  });

  it('re-check right before the send: an item taken in hand meanwhile is not sent', async () => {
    const shack = [tool('Shovel', 1)];
    const h = await arrived(snap([], undefined, shack), snap([seed('Carrot', 1), tool('Shovel', 2)], undefined, shack));
    h.outcome = (move) => { if (move.itemId === 'Carrot') h.state.held = 'Shovel'; return 'ok'; };
    await h.pass();
    expect(h.sends.map((s) => s.itemId)).toEqual(['Carrot']);
    expect(h.runner.status().lastPass).toMatchObject({ planned: 2, sent: 1, rechecked: 1 });
  });

  it('a pending restock-alert auto-store claims the stack: no send', async () => {
    const h = await arrived(snap([]), snap([seed('Carrot', 2)]));
    h.state.claimed = true;
    await h.pass();
    expect(h.sends).toEqual([]);
    expect(h.runner.status().lastPass?.skips).toEqual({ claimed: 1 });
  });

  it('a refusal blocks the key until its counts change', async () => {
    const h = await arrived(snap([]), snap([seed('Carrot', 2)]));
    h.outcome = () => 'refused';
    await h.pass();
    expect(h.runner.status().blocked).toEqual(['Seed:Carrot']);
    expect(h.runner.lastAction()).toBeNull();
  });

  it('unknown answer: stored when the storage count grows within 3 s, else treated as refused', async () => {
    const h = await arrived(snap([]), snap([seed('Carrot', 2)]));
    h.outcome = () => 'unknown';
    h.waitResult = true;
    await h.pass();
    expect(h.waits).toEqual([AUTO_STORE_SETTLE_MS]);
    expect(h.runner.lastAction()).toMatchObject({ kind: 'stored', count: 2 });

    const g = await arrived(snap([]), snap([seed('Carrot', 2)]));
    g.outcome = () => 'unknown';
    g.waitResult = false;
    await g.pass();
    expect(g.runner.status().blocked).toEqual(['Seed:Carrot']);
  });

  it('not sent (no connection): counted, not stored, nothing blocked', async () => {
    const h = await arrived(snap([]), snap([seed('Carrot', 2)]));
    h.outcome = () => 'notSent';
    await h.pass();
    expect(h.runner.status()).toMatchObject({ blocked: [], lastPass: { notSent: 1, stored: 0 } });
  });

  it('after a stored move, the same stack is not sent again and a later take-out is not bounced back', async () => {
    const h = await arrived(snap([]), snap([seed('Carrot', 2)]));
    await h.pass();
    h.state.snapshot = snap([], [seed('Carrot', 502)]);
    await h.pass();
    expect(h.sends).toHaveLength(1);
    h.state.snapshot = snap([seed('Carrot', 502)], []);
    await h.pass();
    expect(h.sends).toHaveLength(1);
    expect(h.runner.status().lastPass?.skips).toEqual({ takenOut: 1 });
  });

  it('a full tool stack is one quiet "full" note, not repeated', async () => {
    const shack = [tool('Shovel', 99)];
    const h = await arrived(snap([], undefined, shack), snap([tool('Shovel', 1)], undefined, shack));
    const seen: unknown[] = [];
    h.runner.onLastActionChange((a) => seen.push(a));
    await h.pass();
    h.state.snapshot = snap([tool('Shovel', 2)], undefined, shack);
    await h.pass();
    expect(h.sends).toEqual([]);
    expect(seen).toEqual([{ kind: 'full', itemType: 'Tool', itemId: 'Shovel', storageId: 'ToolShack', at: 10_000 }]);
  });

  it('a snapshot with no storages (half-loaded) is skipped and keeps the baseline', async () => {
    const h = await arrived(snap([seed('Carrot', 1)]), takeSnapshot({ items: [], storages: [] }) as Snapshot);
    await h.pass();
    h.state.snapshot = snap([seed('Carrot', 1)]);
    await h.pass();
    expect(h.sends).toEqual([]);
    expect(h.runner.status().lastPass).toMatchObject({ planned: 0 });
  });

  it('reset (enable, identity change) makes the next pass a baseline again', async () => {
    const h = await arrived(snap([]), snap([seed('Carrot', 2)]));
    h.runner.reset();
    await h.pass();
    expect(h.sends).toEqual([]);
    expect(h.runner.status().baseline).toBe(true);
  });
});
