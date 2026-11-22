import { onIdentityChange, subscribe } from '../../core/gameState';
import { sendRoomAction, type WebSocketSendFailureReason } from '../../websocket/api';
import { liveContext, readLiveSnapshot } from './live';
import type { PlannedMove } from './plan';
import {
  createAutoStoreRunner,
  type AutoStoreLastAction, type AutoStoreRunner, type AutoStoreSendOutcome, type AutoStoreStatus,
} from './runner';
import { getAutoStoreSettings, onAutoStoreSettingsChange } from './settings';

// The send never reached the server, or the server dropped it unapplied (as gameLock/service.ts:12-13).
const NOT_SENT_REASONS = new Set<WebSocketSendFailureReason>(['throttled', 'no_connection', 'session_not_ready', 'send_failed']);
const NOT_APPLIED_CODES = new Set(['rate_limited', 'dropped_stale', 'invalid_sequence']);

let runner: AutoStoreRunner | null = null;
let cleanups: (() => void)[] = [];
let stopInventory: (() => void) | null = null;
const lastActionListeners = new Set<(action: AutoStoreLastAction | null) => void>();

// PutItemInStorage is rewritten to MoveItem {from:'inventory'} before the wire (wireCommand.ts:12-25); quantity passes through.
async function sendStoreMove(move: PlannedMove, quantity: number): Promise<AutoStoreSendOutcome> {
  const sent = sendRoomAction('PutItemInStorage', { itemId: move.itemId, storageId: move.storageId, quantity });
  if (!sent.ok) return sent.reason && NOT_SENT_REASONS.has(sent.reason) ? 'notSent' : 'refused';
  if (!sent.awaitResult) return 'unknown';
  try {
    const result = await sent.awaitResult();
    if (result.ok) return 'ok';
    if (typeof result.code === 'string' && NOT_APPLIED_CODES.has(result.code)) return 'notSent';
    return result.code === 'handler_error' ? 'unknown' : 'refused';
  } catch {
    return 'unknown';
  }
}

function waitForInventory(check: () => boolean, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    if (check()) { resolve(true); return; }
    let done = false;
    let off: (() => void) | null = null;
    const finish = (value: boolean): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      off?.();
      resolve(value);
    };
    const timer = setTimeout(() => finish(check()), ms);
    off = subscribe('inventory', () => { if (check()) finish(true); });
    if (done) off();
  });
}

const isEnabled = (): boolean => getAutoStoreSettings().enabled;

// Off = no inventory listener at all; switching on starts from a fresh baseline (nothing already in the bag moves).
function syncListening(): void {
  const active = runner;
  if (!active) return;
  if (isEnabled() && !stopInventory) {
    active.reset();
    stopInventory = subscribe('inventory', () => active.wake());
    active.wake();
  } else if (!isEnabled() && stopInventory) {
    stopInventory();
    stopInventory = null;
    active.reset();
  }
}

export function startAutoStore(): void {
  if (runner) return;
  const active = createAutoStoreRunner({
    readSnapshot: readLiveSnapshot,
    isEnabled,
    context: liveContext,
    send: sendStoreMove,
    waitFor: waitForInventory,
    sleep: (ms) => new Promise<void>((resolve) => { setTimeout(resolve, ms); }),
    schedule: (ms, fn) => { const id = setTimeout(fn, ms); return () => clearTimeout(id); },
    now: () => Date.now(),
  });
  runner = active;
  cleanups = [
    active.onLastActionChange((action) => {
      for (const cb of [...lastActionListeners]) {
        try { cb(action); } catch { /* a UI listener must not block the others */ }
      }
    }),
    onAutoStoreSettingsChange(syncListening),
    onIdentityChange(() => { active.reset(); active.wake(); }),
  ];
  syncListening();
}

export function stopAutoStore(): void {
  for (const cleanup of cleanups) cleanup();
  cleanups = [];
  stopInventory?.();
  stopInventory = null;
  runner?.stop();
  runner = null;
}

export function getAutoStoreStatus(): (AutoStoreStatus & { running: true }) | { running: false } {
  return runner ? { running: true, ...runner.status() } : { running: false };
}

export function getAutoStoreLastAction(): AutoStoreLastAction | null {
  return runner?.lastAction() ?? null;
}

export function onAutoStoreLastActionChange(cb: (action: AutoStoreLastAction | null) => void): () => void {
  lastActionListeners.add(cb);
  return () => { lastActionListeners.delete(cb); };
}
