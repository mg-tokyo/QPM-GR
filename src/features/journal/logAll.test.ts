import { describe, expect, it, vi } from 'vitest';

vi.mock('../../core/gameState', () => ({ isGameStateReady: () => false, readSync: () => null, subscribe: () => () => {} }));
vi.mock('../../websocket/api', () => ({ sendRoomAction: () => ({ ok: false }) }));
vi.mock('../../websocket/sendOutcome', () => ({ settleRoomAction: () => Promise.resolve({ outcome: 'refused' }) }));
vi.mock('./photoSubjects', () => ({
  getJournalSubjects: () => [],
  isJournalSubjectRipe: (s: { ripeAtMs?: number }, now: number) => s.ripeAtMs === undefined || s.ripeAtMs <= now,
}));

const { LOG_ALL_GAP_MS, hasCameraInBag, planLogAll, runLogAll } = await import('./logAll');
type Subject = Parameters<typeof planLogAll>[0][number];
type Verdict = Awaited<ReturnType<Parameters<typeof runLogAll>[1]['log']>>;

const crop = (itemId: string, species: string, newVariants: string[], ripeAtMs?: number): Subject => ({
  kind: 'bagItem', target: { kind: 'inventoryItem', itemId }, journalType: 'produce', species, mutations: [], newVariants,
  ...(ripeAtMs !== undefined && { ripeAtMs }),
});

function fakeDeps(verdicts: Verdict[], over: Partial<{ camera: () => boolean; stopAfter: number }> = {}) {
  let clock = 0;
  const sends: { target: unknown; at: number }[] = [];
  const progress: number[] = [];
  return {
    sends,
    progress,
    deps: {
      log: (target: unknown) => {
        sends.push({ target, at: clock });
        return Promise.resolve(verdicts.shift() ?? { outcome: 'ok' as const });
      },
      hasCamera: over.camera ?? (() => true),
      now: () => clock,
      sleep: (ms: number) => { clock += ms; return Promise.resolve(); },
      shouldStop: () => over.stopAfter !== undefined && sends.length >= over.stopAfter,
      onProgress: (p: { done: number }) => { progress.push(p.done); },
    },
  };
}

describe('hasCameraInBag (DAT-1.3)', () => {
  it('needs a Camera tool in the bag items', () => {
    expect(hasCameraInBag({ items: [{ itemType: 'Tool', toolId: 'Camera', quantity: 1 }] })).toBe(true);
    expect(hasCameraInBag({ items: [{ itemType: 'Tool', toolId: 'Shovel' }], storages: [{ items: [{ itemType: 'Tool', toolId: 'Camera' }] }] })).toBe(false);
    expect(hasCameraInBag(null)).toBe(false);
  });
});

describe('planLogAll (DAT-1.3)', () => {
  it('skips unripe subjects and ones whose additions an earlier pick already covers', () => {
    const plan = planLogAll([
      crop('a', 'Carrot', ['Wet']),
      crop('b', 'Carrot', ['Wet']),
      crop('c', 'Carrot', ['Wet', 'Frozen']),
      crop('d', 'Tulip', ['Normal'], 500),
      crop('e', 'Tulip', ['Normal'], 100),
    ], 200);
    expect(plan.map((s) => s.target)).toEqual([
      { kind: 'inventoryItem', itemId: 'a' },
      { kind: 'inventoryItem', itemId: 'c' },
      { kind: 'inventoryItem', itemId: 'e' },
    ]);
  });
});

describe('runLogAll (DAT-1.3)', () => {
  const plan = [crop('a', 'Carrot', ['Wet']), crop('b', 'Lily', ['Gold']), crop('c', 'Rose', ['Normal'])];

  it('sends in order, at least the shutter cooldown apart, and reports progress', async () => {
    const { deps, sends, progress } = fakeDeps([]);
    const result = await runLogAll(plan, deps);
    expect(result).toEqual({ logged: 3, total: 3, end: 'done' });
    expect(sends.map((s) => (s.target as { itemId: string }).itemId)).toEqual(['a', 'b', 'c']);
    expect(sends[1]!.at - sends[0]!.at).toBeGreaterThanOrEqual(LOG_ALL_GAP_MS);
    expect(sends[2]!.at - sends[1]!.at).toBeGreaterThanOrEqual(LOG_ALL_GAP_MS);
    expect(progress).toEqual([1, 2, 3]);
  });

  it('stops at the first refusal with its code and sends nothing after', async () => {
    const { deps, sends } = fakeDeps([{ outcome: 'ok' }, { outcome: 'refused', code: 'camera_in_storage' }]);
    expect(await runLogAll(plan, deps)).toEqual({ logged: 1, total: 3, end: 'refused', species: 'Lily', code: 'camera_in_storage' });
    expect(sends).toHaveLength(2);
  });

  it('retries a not-sent send, and stops unconfirmed on no answer', async () => {
    const retry = fakeDeps([{ outcome: 'notSent', code: 'throttled' }, { outcome: 'ok' }, { outcome: 'unknown', code: 'timeout' }]);
    expect(await runLogAll(plan, retry.deps)).toEqual({ logged: 1, total: 3, end: 'unconfirmed', species: 'Lily', code: 'timeout' });
    expect(retry.sends).toHaveLength(3);
  });

  it('honours Stop before the next send', async () => {
    const { deps, sends } = fakeDeps([], { stopAfter: 1 });
    expect(await runLogAll(plan, deps)).toMatchObject({ logged: 1, end: 'stopped', species: 'Lily' });
    expect(sends).toHaveLength(1);
  });

  it('sends nothing without a Camera in the bag', async () => {
    const { deps, sends } = fakeDeps([], { camera: () => false });
    expect(await runLogAll(plan, deps)).toMatchObject({ logged: 0, end: 'noCamera' });
    expect(sends).toHaveLength(0);
  });
});
