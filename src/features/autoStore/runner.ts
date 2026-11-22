// GRD-2 runner (spec §3): wakes on bag changes, plans with `planPass`, sends one paced, awaited move at a time.
// Timers, reads and the send are injected so the pass loop runs under vitest.

import {
  createPlannerMemory, noteRefused, planPass,
  type PlanContext, type PlannedMove, type PlanSkip, type SkipReason, type Snapshot,
} from './plan';

/** `unknown` (legacy send, result timeout) is settled from the storage count; `notSent` never reached the server. */
export type AutoStoreSendOutcome = 'ok' | 'refused' | 'notSent' | 'unknown';

export interface AutoStoreRunnerDeps {
  /** Null while the inventory has not loaded. */
  readSnapshot(): Snapshot | null;
  isEnabled(): boolean;
  context(nowMs: number): PlanContext;
  /** Transmits synchronously, resolves with the server's verdict. */
  send(move: PlannedMove, quantity: number): Promise<AutoStoreSendOutcome>;
  /** True as soon as `check` holds, false once `ms` passed without it. */
  waitFor(check: () => boolean, ms: number): Promise<boolean>;
  sleep(ms: number): Promise<void>;
  schedule(ms: number, fn: () => void): () => void;
  now(): number;
}

// Aries debounce 800 ms, GC 200 ms between sends (spec F13); restock's unknown-verdict wait (autoStore.ts:115).
export const AUTO_STORE_WAKE_DEBOUNCE_MS = 800;
export const AUTO_STORE_SEND_GAP_MS = 200;
export const AUTO_STORE_SETTLE_MS = 3_000;

export type AutoStoreLastAction =
  | { kind: 'stored'; itemType: string; itemId: string; storageId: string; count: number; at: number }
  | { kind: 'full'; itemType: string; itemId: string; storageId: string; at: number };

export interface AutoStorePassSummary {
  at: number;
  planned: number;
  /** Planned, then dropped by the re-check right before its send. */
  rechecked: number;
  sent: number;
  stored: number;
  refused: number;
  notSent: number;
  skips: Partial<Record<SkipReason, number>>;
}

export interface AutoStoreStatus {
  enabled: boolean;
  /** False until the first look after start, enable or an identity change. */
  baseline: boolean;
  busy: boolean;
  blocked: string[];
  lastPass: AutoStorePassSummary | null;
  lastAction: AutoStoreLastAction | null;
}

export interface AutoStoreRunner {
  wake(): void;
  /** Forget the baseline: the next pass only looks (enable, identity change). */
  reset(): void;
  stop(): void;
  status(): AutoStoreStatus;
  lastAction(): AutoStoreLastAction | null;
  onLastActionChange(cb: (action: AutoStoreLastAction | null) => void): () => void;
}

const storedIn = (snapshot: Snapshot | null, storageId: string, key: string): number =>
  snapshot?.storages.get(storageId)?.get(key) ?? 0;

/** `snapshot` as it reads once `quantity` of `key` moved from the bag into `storageId`. */
function withMove(snapshot: Snapshot, key: string, storageId: string, quantity: number): Snapshot {
  const bag = new Map(snapshot.bag);
  const left = (bag.get(key) ?? 0) - quantity;
  if (left > 0) bag.set(key, left); else bag.delete(key);
  const storages = new Map(snapshot.storages);
  const counts = new Map(storages.get(storageId) ?? []);
  counts.set(key, (counts.get(key) ?? 0) + quantity);
  storages.set(storageId, counts);
  return { ...snapshot, bag, storages };
}

export function createAutoStoreRunner(deps: AutoStoreRunnerDeps): AutoStoreRunner {
  let stopped = false;
  let busy = false;
  let again = false;
  let generation = 0;
  let prev: Snapshot | null = null;
  let memory = createPlannerMemory();
  let lastPass: AutoStorePassSummary | null = null;
  let last: AutoStoreLastAction | null = null;
  let cancelWake: (() => void) | null = null;
  const listeners = new Set<(action: AutoStoreLastAction | null) => void>();

  function setLast(next: AutoStoreLastAction): void {
    last = next;
    for (const cb of [...listeners]) {
      try { cb(last); } catch { /* a UI listener must not stop the runner */ }
    }
  }

  // Spec D "storage full → one quiet line, no repeat".
  function noteFull(skips: readonly PlanSkip[]): void {
    const full = skips.find((s) => s.reason === 'full' && s.storageId);
    if (!full?.storageId) return;
    if (last?.kind === 'full' && last.itemType === full.itemType && last.itemId === full.itemId && last.storageId === full.storageId) return;
    setLast({ kind: 'full', itemType: full.itemType, itemId: full.itemId, storageId: full.storageId, at: deps.now() });
  }

  /** The planned amount still due now (0 = drop it): taken out, held, switched off or filled since the plan. */
  function recheck(base: Snapshot, move: PlannedMove, fresh: Snapshot): number {
    const current = planPass(base, fresh, memory, deps.context(deps.now())).moves
      .find((m) => m.key === move.key && m.storageId === move.storageId);
    return current ? Math.min(move.quantity, current.quantity) : 0;
  }

  async function settle(move: PlannedMove, quantity: number, storedBefore: number): Promise<AutoStoreSendOutcome> {
    const outcome = await deps.send(move, quantity).catch((): AutoStoreSendOutcome => 'unknown');
    if (outcome !== 'unknown') return outcome;
    const grew = await deps.waitFor(
      () => storedIn(deps.readSnapshot(), move.storageId, move.key) > storedBefore,
      AUTO_STORE_SETTLE_MS,
    );
    return grew ? 'ok' : 'refused';
  }

  async function runOnce(): Promise<void> {
    if (!deps.isEnabled()) { prev = null; return; }
    const now = deps.readSnapshot();
    // No storages at all reads as a half-loaded inventory (room load); a real one has nowhere to store anyway.
    if (!now || now.storages.size === 0) return;
    const gen = generation;
    const base = prev;
    const result = planPass(base, now, memory, deps.context(deps.now()));
    prev = now;
    if (!base) return;

    const skips: Partial<Record<SkipReason, number>> = {};
    for (const s of result.skips) skips[s.reason] = (skips[s.reason] ?? 0) + 1;
    const summary: AutoStorePassSummary = {
      at: deps.now(), planned: result.moves.length, rechecked: 0, sent: 0, stored: 0, refused: 0, notSent: 0, skips,
    };
    noteFull(result.skips);

    let next = now;
    for (const [index, move] of result.moves.entries()) {
      if (index > 0) await deps.sleep(AUTO_STORE_SEND_GAP_MS);
      if (stopped || gen !== generation || !deps.isEnabled()) break;
      const fresh = deps.readSnapshot();
      if (!fresh) break;
      const quantity = recheck(base, move, fresh);
      if (quantity <= 0) { summary.rechecked++; continue; }
      summary.sent++;
      const outcome = await settle(move, quantity, storedIn(fresh, move.storageId, move.key));
      if (gen !== generation) break;
      if (outcome === 'ok') {
        summary.stored++;
        next = withMove(next, move.key, move.storageId, quantity);
        setLast({ kind: 'stored', itemType: move.itemType, itemId: move.itemId, storageId: move.storageId, count: quantity, at: deps.now() });
      } else if (outcome === 'refused') {
        summary.refused++;
        const after = deps.readSnapshot();
        if (after) noteRefused(memory, move.key, after);
      } else {
        summary.notSent++;
      }
    }
    // Our own moves are folded in, so a later take-out of a stored stack still reads as a storage drop.
    if (gen === generation) prev = next;
    lastPass = summary;
  }

  async function run(): Promise<void> {
    if (busy) { again = true; return; }
    busy = true;
    try {
      do {
        again = false;
        await runOnce();
      } while (again && !stopped);
    } finally {
      busy = false;
    }
  }

  function wake(): void {
    if (stopped || cancelWake) return;
    cancelWake = deps.schedule(AUTO_STORE_WAKE_DEBOUNCE_MS, () => { cancelWake = null; void run(); });
  }

  return {
    wake,
    reset(): void {
      generation++;
      prev = null;
      memory = createPlannerMemory();
    },
    stop(): void {
      stopped = true;
      generation++;
      cancelWake?.();
      cancelWake = null;
      listeners.clear();
    },
    status: (): AutoStoreStatus => ({
      enabled: deps.isEnabled(),
      baseline: prev !== null,
      busy,
      blocked: [...memory.blocked.keys()],
      lastPass,
      lastAction: last,
    }),
    lastAction: () => last,
    onLastActionChange(cb): () => void {
      listeners.add(cb);
      return () => { listeners.delete(cb); };
    },
  };
}
