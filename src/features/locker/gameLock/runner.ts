import type { WalkedSlot } from '../../garden/slotWalk';
import type { LockerConfig } from '../types';
import { planGameLocks, slotLockId, type GameLockTarget } from './plan';

/**
 * Verdict on one `SetGrowSlotLock`. `refused` is not retried until the Locker config changes;
 * `notSent` (throttled, no connection, dropped) is retried later; `unknown` (legacy, timeout) is settled from the garden.
 */
export type GameLockSendOutcome = 'ok' | 'refused' | 'notSent' | 'unknown';

export interface GameLockRunnerDeps {
  /** Own garden slots from the newest snapshot; null when there is none (spectating, not loaded). */
  readSlots(): readonly WalkedSlot[] | null;
  getConfig(): LockerConfig;
  playerId(): string | null;
  /** Transmits synchronously, resolves with the server's verdict. */
  send(target: GameLockTarget, locked: boolean): Promise<GameLockSendOutcome>;
  sleep(ms: number): Promise<void>;
  schedule(ms: number, fn: () => void): () => void;
  now(): number;
  loadOwned(playerId: string): Set<string>;
  saveOwned(playerId: string, ids: Iterable<string>): void;
  getReleased(playerId: string): ReadonlySet<string>;
  setReleased(playerId: string, ids: Iterable<string>): void;
}

export const GAME_LOCK_BATCH_CAP = 15;
export const GAME_LOCK_SEND_GAP_MS = 100;
/** How long a sent slot waits for its garden update before the planner may judge it again. */
export const GAME_LOCK_SETTLE_MS = 3000;
export const GAME_LOCK_WAKE_DEBOUNCE_MS = 200;

export interface GameLockPassSummary {
  at: number;
  planned: number;
  sent: number;
  skipped: number;
  refused: number;
  notSent: number;
  unknown: number;
  deferred: number;
}

export interface GameLockStatus {
  active: boolean;
  playerId: string | null;
  owned: number;
  pending: string[];
  refused: string[];
  released: number;
  lastPass: GameLockPassSummary | null;
}

interface PendingSend {
  locked: boolean;
  /** Server said ok; otherwise ownership is decided by what the garden shows. */
  confirmed: boolean;
  until: number;
}

export interface GameLockRunner {
  wake(): void;
  /** Locker config changed: hand-unlocks and refusals are forgotten (D3), then a pass runs. */
  onConfigChange(): void;
  onIdentityChange(): void;
  stop(): void;
  count(): number;
  status(): GameLockStatus;
  onCountChange(cb: (count: number) => void): () => void;
}

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const id of a) if (!b.has(id)) return false;
  return true;
}

export function createGameLockRunner(deps: GameLockRunnerDeps): GameLockRunner {
  let stopped = false;
  let busy = false;
  let again = false;
  let player: string | null = null;
  let owned = new Set<string>();
  const pending = new Map<string, PendingSend>();
  const refused = new Set<string>();
  let lastPass: GameLockPassSummary | null = null;
  let cancelWake: (() => void) | null = null;
  let cancelSettle: (() => void) | null = null;
  let retryLater = false;
  const countListeners = new Set<(count: number) => void>();

  function emitCount(): void {
    for (const cb of countListeners) {
      try { cb(owned.size); } catch { /* a UI listener must not stop the runner */ }
    }
  }

  function setOwned(next: Set<string>): void {
    if (player === null || sameSet(owned, next)) return;
    owned = next;
    deps.saveOwned(player, owned);
    emitCount();
  }

  function bindPlayer(id: string): void {
    if (id === player) return;
    player = id;
    owned = deps.loadOwned(id);
    pending.clear();
    refused.clear();
    emitCount();
  }

  function settlePending(slots: readonly WalkedSlot[]): void {
    if (pending.size === 0) return;
    const byId = new Map<string, WalkedSlot>();
    for (const slot of slots) byId.set(slotLockId(slot), slot);
    const now = deps.now();
    const next = new Set(owned);
    for (const [id, send] of pending) {
      const slot = byId.get(id);
      if (!slot) { pending.delete(id); continue; }
      if (slot.locked === send.locked) {
        pending.delete(id);
        if (!send.confirmed) {
          if (send.locked) next.add(id); else next.delete(id);
        }
      } else if (now >= send.until) {
        pending.delete(id);
        if (!send.confirmed) refused.add(id);
      }
    }
    setOwned(next);
  }

  function armSettleWake(): void {
    cancelSettle?.();
    cancelSettle = null;
    if (stopped || (pending.size === 0 && !retryLater)) return;
    let earliest = retryLater ? deps.now() + GAME_LOCK_SETTLE_MS : Infinity;
    retryLater = false;
    for (const send of pending.values()) earliest = Math.min(earliest, send.until);
    cancelSettle = deps.schedule(Math.max(0, earliest - deps.now()) + 1, () => { cancelSettle = null; wake(); });
  }

  // Re-reads the slot just before its send: harvested, replaced or already in the wanted state → skip.
  function stillWanted(id: string, locked: boolean): GameLockTarget | null {
    if (player === null) return null;
    const slot = deps.readSlots()?.find((s) => slotLockId(s) === id);
    if (!slot) return null;
    const config = deps.getConfig();
    const plan = planGameLocks({
      slots: [slot], config, active: config.gameLockSync, owned,
      released: deps.getReleased(player), pending: new Set(pending.keys()),
    });
    return (locked ? plan.lock : plan.unlock).find((t) => t.id === id) ?? null;
  }

  /** One pass; true when slots are left over for another. */
  async function runOnce(): Promise<boolean> {
    const id = deps.playerId();
    const slots = deps.readSlots();
    if (!id || !slots) return false;
    bindPlayer(id);
    settlePending(slots);

    const config = deps.getConfig();
    if (!config.gameLockSync && owned.size === 0) return false;

    const plan = planGameLocks({
      slots, config, active: config.gameLockSync, owned,
      released: deps.getReleased(id), pending: new Set(pending.keys()),
    });
    deps.setReleased(id, plan.released);
    setOwned(new Set(plan.owned));

    const queue = [
      ...plan.unlock.map((target) => ({ target, locked: false })),
      ...plan.lock.map((target) => ({ target, locked: true })),
    ].filter((item) => !refused.has(item.target.id));
    const batch = queue.slice(0, GAME_LOCK_BATCH_CAP);
    const summary: GameLockPassSummary = {
      at: deps.now(), planned: queue.length, sent: 0, skipped: 0, refused: 0, notSent: 0, unknown: 0,
      deferred: queue.length - batch.length,
    };

    const results: Promise<{ id: string; locked: boolean; outcome: GameLockSendOutcome }>[] = [];
    for (const [index, item] of batch.entries()) {
      if (index > 0) await deps.sleep(GAME_LOCK_SEND_GAP_MS);
      if (stopped || deps.playerId() !== id) break;
      const target = stillWanted(item.target.id, item.locked);
      if (!target) { summary.skipped++; continue; }
      pending.set(target.id, { locked: item.locked, confirmed: false, until: deps.now() + GAME_LOCK_SETTLE_MS });
      summary.sent++;
      results.push(deps.send(target, item.locked)
        .catch((): GameLockSendOutcome => 'unknown')
        .then((outcome) => ({ id: target.id, locked: item.locked, outcome })));
    }

    const outcomes = await Promise.all(results);
    if (player !== id) return false;
    const next = new Set(owned);
    for (const { id: slotId, locked, outcome } of outcomes) {
      const send = pending.get(slotId);
      if (outcome === 'ok') {
        if (locked) next.add(slotId); else next.delete(slotId);
        if (send) send.confirmed = true;
      } else if (outcome === 'refused') {
        summary.refused++;
        pending.delete(slotId);
        refused.add(slotId);
      } else if (outcome === 'notSent') {
        summary.notSent++;
        pending.delete(slotId);
        retryLater = true;
      } else {
        summary.unknown++;
      }
    }
    setOwned(next);
    lastPass = summary;
    return summary.deferred > 0 && !stopped;
  }

  async function run(): Promise<void> {
    if (busy) { again = true; return; }
    busy = true;
    try {
      let more = true;
      while (more && !stopped) {
        again = false;
        more = (await runOnce()) || again;
      }
    } finally {
      busy = false;
      armSettleWake();
    }
  }

  function wake(): void {
    if (stopped || cancelWake) return;
    cancelWake = deps.schedule(GAME_LOCK_WAKE_DEBOUNCE_MS, () => { cancelWake = null; void run(); });
  }

  return {
    wake,
    onConfigChange(): void {
      refused.clear();
      if (player !== null) deps.setReleased(player, []);
      wake();
    },
    onIdentityChange(): void {
      player = null;
      wake();
    },
    stop(): void {
      stopped = true;
      cancelWake?.();
      cancelSettle?.();
      cancelWake = null;
      cancelSettle = null;
      countListeners.clear();
    },
    count: () => owned.size,
    status(): GameLockStatus {
      const config = deps.getConfig();
      return {
        active: config.gameLockSync && config.enabled,
        playerId: player,
        owned: owned.size,
        pending: [...pending.keys()],
        refused: [...refused],
        released: player ? deps.getReleased(player).size : 0,
        lastPass,
      };
    },
    onCountChange(cb): () => void {
      countListeners.add(cb);
      return () => { countListeners.delete(cb); };
    },
  };
}
