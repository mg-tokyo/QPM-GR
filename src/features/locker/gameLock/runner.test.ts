import { describe, expect, it } from 'vitest';
import type { WalkedSlot } from '../../garden/slotWalk';
import type { LockerConfig } from '../types';
import { slotLockId, type GameLockTarget } from './plan';
import {
  createGameLockRunner, GAME_LOCK_BATCH_CAP, GAME_LOCK_SEND_GAP_MS, GAME_LOCK_SETTLE_MS, type GameLockSendOutcome,
} from './runner';

const config = (over: Partial<LockerConfig> = {}): LockerConfig => ({
  enabled: true,
  inventoryReserve: { enabled: false, minFreeSlots: 5 },
  hatchLock: false, eggLocks: {}, plantLocks: { Carrot: true }, mutationLocks: {}, harvestLock: false,
  decorPickupLock: false, decorLocks: {}, sellAllCropsLock: false, cropSellLocks: {}, petSellGuard: false,
  harvestFilter: {
    filterMode: 'LOCK', scaleLockMode: 'NONE', minScalePct: 50, maxScalePct: 100,
    colorGold: false, colorRainbow: false, colorNormal: false, weatherMode: 'ANY', weatherTags: [], weatherRecipes: [],
  },
  cropOverrides: {},
  gameLockSync: true,
  ...over,
});

const slot = (tile: number, over: Partial<WalkedSlot> = {}): WalkedSlot => ({
  tileKey: `g:${tile}`, slotId: 0, startTime: 1000, species: 'Carrot', baseSpecies: 'Carrot',
  mutations: [], size: 80, locked: false, ...over,
});

const tick = () => new Promise<void>((resolve) => { setTimeout(resolve, 0); });

interface HarnessOptions {
  slots: WalkedSlot[];
  config?: LockerConfig;
  owned?: string[];
  seated?: boolean;
  outcome?: (target: GameLockTarget, locked: boolean) => GameLockSendOutcome;
  /** Whether an accepted send shows up in the garden (default true). */
  applies?: boolean;
  onSend?: (target: GameLockTarget) => void;
}

function harness(opts: HarnessOptions) {
  let slots = opts.slots;
  let cfg = opts.config ?? config();
  let now = 10_000;
  const sends: { id: string; locked: boolean }[] = [];
  const sleeps: number[] = [];
  const tasks: { at: number; fn: () => void }[] = [];
  const saved = new Map<string, string[]>([['p1', opts.owned ?? []]]);
  const released = new Map<string, Set<string>>();
  const counts: number[] = [];

  const runner = createGameLockRunner({
    readSlots: () => (opts.seated === false ? null : slots),
    getConfig: () => cfg,
    playerId: () => 'p1',
    send: (target, locked) => {
      sends.push({ id: target.id, locked });
      opts.onSend?.(target);
      const outcome = opts.outcome?.(target, locked) ?? 'ok';
      if ((outcome === 'ok' || outcome === 'unknown') && opts.applies !== false) {
        slots = slots.map((s) => (slotLockId(s) === target.id ? { ...s, locked } : s));
      }
      return Promise.resolve(outcome);
    },
    sleep: (ms) => { sleeps.push(ms); now += ms; return Promise.resolve(); },
    schedule: (ms, fn) => {
      const task = { at: now + ms, fn };
      tasks.push(task);
      return () => { const i = tasks.indexOf(task); if (i >= 0) tasks.splice(i, 1); };
    },
    now: () => now,
    loadOwned: (p) => new Set(saved.get(p) ?? []),
    saveOwned: (p, ids) => { saved.set(p, [...ids]); },
    getReleased: (p) => released.get(p) ?? new Set(),
    setReleased: (p, ids) => { released.set(p, new Set(ids)); },
  });
  runner.onCountChange((c) => counts.push(c));

  /** Runs every scheduled task due within `ms` from now, letting each pass finish. */
  async function advance(ms: number): Promise<void> {
    const until = now + ms;
    for (;;) {
      await tick();
      tasks.sort((a, b) => a.at - b.at);
      const next = tasks[0];
      if (!next || next.at > until) break;
      tasks.shift();
      now = Math.max(now, next.at);
      next.fn();
      for (let i = 0; i < 5; i++) await tick();
    }
    now = Math.max(now, until);
  }

  return {
    runner, sends, sleeps, saved, released, counts,
    advance,
    setSlots: (next: WalkedSlot[]) => { slots = next; },
    getSlots: () => slots,
    setConfig: (next: LockerConfig) => { cfg = next; },
  };
}

describe('createGameLockRunner (GRD-1.3)', () => {
  it('sends at most 15 per pass, 100 ms apart, and takes the rest in the next pass', async () => {
    const h = harness({ slots: Array.from({ length: 20 }, (_, i) => slot(i)) });
    h.runner.wake();
    await h.advance(250);
    expect(h.sends).toHaveLength(20);
    expect(h.sends.every((s) => s.locked)).toBe(true);
    expect(h.sleeps.every((ms) => ms === GAME_LOCK_SEND_GAP_MS)).toBe(true);
    // 14 gaps inside the first batch of 15, 4 inside the second batch of 5.
    expect(h.sleeps).toHaveLength(GAME_LOCK_BATCH_CAP - 1 + 4);
    expect(h.saved.get('p1')).toHaveLength(20);
    expect(h.runner.count()).toBe(20);
    expect(h.counts.at(-1)).toBe(20);
  });

  it('re-reads each slot before its send and skips one harvested meanwhile', async () => {
    const h = harness({
      slots: [slot(1), slot(2)],
      onSend: () => { h.setSlots(h.getSlots().filter((s) => s.tileKey !== 'g:2')); },
    });
    h.runner.wake();
    await h.advance(250);
    expect(h.sends.map((s) => s.id)).toEqual(['g:1|0|1000']);
    expect(h.runner.status().lastPass?.skipped).toBe(1);
  });

  it('never retries a refused slot until the Locker config changes', async () => {
    let refuse = true;
    const h = harness({ slots: [slot(1)], outcome: () => (refuse ? 'refused' : 'ok') });
    h.runner.wake();
    await h.advance(250);
    h.runner.wake();
    await h.advance(250);
    expect(h.sends).toHaveLength(1);
    expect(h.runner.status().refused).toEqual(['g:1|0|1000']);
    expect(h.runner.count()).toBe(0);

    refuse = false;
    h.runner.onConfigChange();
    await h.advance(250);
    expect(h.sends).toHaveLength(2);
    expect(h.runner.count()).toBe(1);
  });

  it('switch off removes only the padlocks QPM placed, never a hand-placed one', async () => {
    const mine = slot(1, { locked: true });
    const h = harness({
      slots: [mine, slot(2, { locked: true })],
      owned: [slotLockId(mine)],
      config: config({ gameLockSync: false }),
    });
    h.runner.wake();
    await h.advance(250);
    expect(h.sends).toEqual([{ id: 'g:1|0|1000', locked: false }]);
    expect(h.saved.get('p1')).toEqual([]);
    expect(h.getSlots().find((s) => s.tileKey === 'g:2')?.locked).toBe(true);
  });

  it('a Locker rule change removes QPM padlocks that no longer match', async () => {
    const h = harness({ slots: [slot(1), slot(2, { species: 'Tomato', baseSpecies: 'Tomato' })] });
    h.runner.wake();
    await h.advance(250);
    expect(h.sends).toEqual([{ id: 'g:1|0|1000', locked: true }]);

    h.setConfig(config({ plantLocks: {} }));
    h.runner.onConfigChange();
    await h.advance(GAME_LOCK_SETTLE_MS);
    expect(h.sends.at(-1)).toEqual({ id: 'g:1|0|1000', locked: false });
    expect(h.runner.count()).toBe(0);
  });

  it('sends nothing without an own garden (spectating or not loaded)', async () => {
    const h = harness({ slots: [slot(1)], seated: false });
    h.runner.wake();
    await h.advance(250);
    expect(h.sends).toEqual([]);
  });

  it('an unknown outcome is owned once the garden shows the padlock', async () => {
    const h = harness({ slots: [slot(1)], outcome: () => 'unknown' });
    h.runner.wake();
    await h.advance(250);
    expect(h.runner.count()).toBe(0);
    expect(h.runner.status().pending).toEqual(['g:1|0|1000']);
    await h.advance(GAME_LOCK_SETTLE_MS + 300);
    expect(h.runner.count()).toBe(1);
    expect(h.sends).toHaveLength(1);
  });

  it('an unknown outcome the garden never shows counts as refused after the settle window', async () => {
    const h = harness({ slots: [slot(1)], outcome: () => 'unknown', applies: false });
    h.runner.wake();
    await h.advance(GAME_LOCK_SETTLE_MS + 300);
    await h.advance(GAME_LOCK_SETTLE_MS);
    expect(h.sends).toHaveLength(1);
    expect(h.runner.status().refused).toEqual(['g:1|0|1000']);
  });

  it('a send that never left (throttled, no connection) is tried again later', async () => {
    let first = true;
    const h = harness({
      slots: [slot(1)],
      outcome: () => { const o: GameLockSendOutcome = first ? 'notSent' : 'ok'; first = false; return o; },
    });
    h.runner.wake();
    await h.advance(250);
    expect(h.sends).toHaveLength(1);
    await h.advance(GAME_LOCK_SETTLE_MS + 300);
    expect(h.sends).toHaveLength(2);
    expect(h.runner.count()).toBe(1);
  });

  it('a padlock the player removes by hand stays off until the config changes', async () => {
    const h = harness({ slots: [slot(1)] });
    h.runner.wake();
    await h.advance(GAME_LOCK_SETTLE_MS);
    expect(h.runner.count()).toBe(1);

    h.setSlots([slot(1, { locked: false })]);
    h.runner.wake();
    await h.advance(250);
    expect(h.sends).toHaveLength(1);
    expect(h.runner.count()).toBe(0);
    expect(h.released.get('p1')?.has('g:1|0|1000')).toBe(true);

    h.runner.onConfigChange();
    await h.advance(250);
    expect(h.sends).toHaveLength(2);
  });

  it('stop cancels pending wakes', async () => {
    const h = harness({ slots: [slot(1)] });
    h.runner.wake();
    h.runner.stop();
    await h.advance(250);
    expect(h.sends).toEqual([]);
  });
});
