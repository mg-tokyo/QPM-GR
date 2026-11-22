import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PhonePushOptions, PhonePushResult } from '../../features/shop/phonePushSync';
import type { PhonePushLast } from '../../features/shop/phonePushPrefs';

vi.mock('../../i18n', () => ({
  t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key} ${JSON.stringify(vars)}` : key),
}));
let playerId: string | null = 'p1';
vi.mock('../../core/playerContext', () => ({ getPlayerIdSync: () => playerId }));

const runs: PhonePushOptions[] = [];
let answers: PhonePushResult[] = [];
let gate: Promise<void> | null = null;
vi.mock('../../features/shop/phonePushSync', () => ({
  runPhonePushSync: async (opts: PhonePushOptions) => {
    runs.push(opts);
    if (gate) await gate;
    const next = answers.shift();
    if (!next) throw new Error('no answer queued');
    return next;
  },
}));

const saved: Array<{ id: string; result: PhonePushResult; upToDate: boolean }> = [];
let last: PhonePushLast | null = null;
vi.mock('../../features/shop/phonePushPrefs', () => ({
  getNightStages: () => ['sunset'],
  getLastSync: () => last,
  saveLastSync: (id: string, result: PhonePushResult, upToDate: boolean) => { saved.push({ id, result, upToDate }); },
}));

let confirmAnswer = true;
const confirms: Array<{ message: unknown; pointerOnly?: boolean }> = [];
const toasts: Array<{ message: string; variant: string | undefined }> = [];
vi.mock('../components', () => ({
  showConfirmDialog: (opts: { message: unknown; pointerOnly?: boolean }) => { confirms.push(opts); return Promise.resolve(confirmAnswer); },
  showToast: (message: string, opts?: { variant?: string }) => { toasts.push({ message, variant: opts?.variant }); },
}));

import { getPhonePushPhase, phonePushSummary, startPhonePushSync } from './phonePushFlow';

const topic = (itemId: string) => ({ subject: 'QuinoaSeedInStock', itemId });

function result(over: Partial<PhonePushResult> = {}): PhonePushResult {
  return {
    ok: true, error: null, dryRun: true, added: [], removed: [], skipped: [],
    pending: { add: [], remove: [] }, unchanged: 0, failed: null, ...over,
  };
}

beforeEach(() => {
  playerId = 'p1';
  runs.length = 0;
  answers = [];
  gate = null;
  saved.length = 0;
  last = null;
  confirmAnswer = true;
  confirms.length = 0;
  toasts.length = 0;
});

describe('phone push click flow (ALR-8.3)', () => {
  it('nothing to change: one read, no confirm, saved as up to date', async () => {
    const check = result({ unchanged: 3 });
    answers = [check];
    await startPhonePushSync();
    expect(runs).toEqual([{ nightStages: ['sunset'], dryRun: true }]);
    expect(confirms).toHaveLength(0);
    expect(saved).toEqual([{ id: 'p1', result: check, upToDate: true }]);
    expect(toasts.at(-1)).toEqual({ message: 'feature.phonePush.upToDate', variant: 'success' });
  });

  it('cancel at the confirm sends nothing and saves nothing', async () => {
    answers = [result({ pending: { add: [topic('Carrot'), topic('Cactus')], remove: [] } })];
    confirmAnswer = false;
    await startPhonePushSync();
    expect(runs).toHaveLength(1);
    expect(confirms[0]?.message).toBe('feature.phonePush.confirmCounts {"add":2,"remove":0}');
    expect(confirms[0]?.pointerOnly).toBe(true);
    expect(saved).toHaveLength(0);
    expect(getPhonePushPhase()).toBe('idle');
  });

  it('confirm runs the real sync with the stored night stages and saves its result', async () => {
    const done = result({ dryRun: false, added: [topic('Carrot')], skipped: [{ pin: 'tool:Shovel', reason: 'not-offered' }] });
    answers = [result({ pending: { add: [topic('Carrot')], remove: [] }, skipped: done.skipped }), done];
    await startPhonePushSync();
    expect(confirms[0]?.message).toBe('feature.phonePush.confirmCounts {"add":1,"remove":0} feature.phonePush.confirmSkipped {"count":1}');
    expect(runs).toEqual([{ nightStages: ['sunset'], dryRun: true }, { nightStages: ['sunset'], dryRun: false }]);
    expect(saved).toEqual([{ id: 'p1', result: done, upToDate: false }]);
    expect(toasts).toHaveLength(0);
  });

  it('a refusal before the server was asked keeps the last result; a list failure replaces it', async () => {
    answers = [result({ ok: false, error: 'no-room' })];
    await startPhonePushSync();
    expect(saved).toHaveLength(0);
    expect(toasts.at(-1)).toEqual({ message: 'feature.phonePush.error.noRoom', variant: 'error' });

    answers = [result({ ok: false, error: 'version-expired', failed: { action: 'list', topic: null, status: 409 } })];
    await startPhonePushSync();
    expect(saved).toHaveLength(1);
    expect(toasts.at(-1)?.message).toBe('feature.phonePush.error.versionExpired');
  });

  it('a stopped sync is saved and shows the status in its message', async () => {
    const stopped = result({ ok: false, error: 'request-failed', dryRun: false, added: [topic('Carrot')], failed: { action: 'subscribe', topic: topic('Cactus'), status: 500 } });
    answers = [result({ pending: { add: [topic('Carrot'), topic('Cactus')], remove: [] } }), stopped];
    await startPhonePushSync();
    expect(saved.at(-1)?.result).toBe(stopped);
    expect(toasts.at(-1)?.message).toBe('feature.phonePush.error.requestFailed {"status":500}');
  });

  it('a second click while one runs is refused without a request', async () => {
    let release: () => void = () => {};
    gate = new Promise((resolve) => { release = resolve; });
    answers = [result()];
    const first = startPhonePushSync();
    expect(getPhonePushPhase()).toBe('checking');
    await startPhonePushSync();
    expect(runs).toHaveLength(1);
    expect(toasts.at(-1)?.message).toBe('feature.phonePush.error.busy');
    release();
    await first;
    expect(getPhonePushPhase()).toBe('idle');
  });
});

describe('phone push summary', () => {
  it('never, up to date, done and stopped', () => {
    expect(phonePushSummary()).toBe('feature.phonePush.neverSynced');
    last = { at: 1, upToDate: true, result: result({ unchanged: 4 }) };
    expect(phonePushSummary()).toBe('feature.phonePush.summaryUpToDate {"count":4}');
    last = { at: 1, upToDate: false, result: result({ added: [topic('A')], skipped: [{ pin: 'x:y', reason: 'unknown-item' }] }) };
    expect(phonePushSummary()).toBe('feature.phonePush.summaryDone {"added":1,"removed":0,"skipped":1}');
    last = { at: 1, upToDate: false, result: result({ ok: false, error: 'network', removed: [topic('B')] }) };
    expect(phonePushSummary()).toBe('feature.phonePush.summaryStopped {"added":0,"removed":1,"skipped":0}');
    playerId = null;
    expect(phonePushSummary()).toBe('feature.phonePush.neverSynced');
  });
});
