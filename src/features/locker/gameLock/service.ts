import { onIdentityChange } from '../../../core/gameState';
import { getPlayerIdSync } from '../../../core/playerContext';
import { forceRefreshGarden, getGardenSnapshot, onGardenSnapshot } from '../../garden/bridge';
import { walkPlantSlots } from '../../garden/slotWalk';
import { sendRoomAction, type WebSocketSendFailureReason } from '../../../websocket/api';
import { getLockerConfig, subscribeLockerConfig } from '../state';
import type { GameLockTarget } from './plan';
import { forgetReleased, getReleased, loadOwned, saveOwned, setReleased } from './record';
import { createGameLockRunner, type GameLockRunner, type GameLockSendOutcome, type GameLockStatus } from './runner';

// The send never reached the server, or the server dropped it unapplied: safe to try again later.
const NOT_SENT_REASONS = new Set<WebSocketSendFailureReason>(['throttled', 'no_connection', 'session_not_ready', 'send_failed']);
const NOT_APPLIED_CODES = new Set(['rate_limited', 'dropped_stale', 'invalid_sequence']);

let runner: GameLockRunner | null = null;
let cleanups: (() => void)[] = [];
const countListeners = new Set<(count: number) => void>();

async function sendGameLock(target: GameLockTarget, locked: boolean): Promise<GameLockSendOutcome> {
  const sent = sendRoomAction('SetGrowSlotLock', { slot: target.slot, growSlotId: target.growSlotId, locked });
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

function readSlots() {
  forceRefreshGarden();
  const snapshot = getGardenSnapshot();
  return snapshot ? walkPlantSlots(snapshot) : null;
}

export function startGameLockSync(): void {
  if (runner) return;
  const active = createGameLockRunner({
    readSlots,
    getConfig: getLockerConfig,
    playerId: getPlayerIdSync,
    send: sendGameLock,
    sleep: (ms) => new Promise<void>((resolve) => { setTimeout(resolve, ms); }),
    schedule: (ms, fn) => { const id = setTimeout(fn, ms); return () => clearTimeout(id); },
    now: () => Date.now(),
    loadOwned,
    saveOwned,
    getReleased,
    setReleased,
  });
  runner = active;
  cleanups = [
    active.onCountChange((count) => { for (const cb of countListeners) cb(count); }),
    onGardenSnapshot(() => active.wake(), false),
    subscribeLockerConfig(() => active.onConfigChange()),
    onIdentityChange(() => { forgetReleased(); active.onIdentityChange(); }),
  ];
  active.wake();
}

/** Teardown only: QPM's padlocks stay on the crops (the game's hold-to-unlock removes them). */
export function stopGameLockSync(): void {
  for (const cleanup of cleanups) cleanup();
  cleanups = [];
  runner?.stop();
  runner = null;
}

export function getGameLockCount(): number {
  return runner?.count() ?? 0;
}

export function onGameLockCountChange(cb: (count: number) => void): () => void {
  countListeners.add(cb);
  return () => { countListeners.delete(cb); };
}

export function getGameLockStatus(): (GameLockStatus & { running: true }) | { running: false } {
  return runner ? { running: true, ...runner.status() } : { running: false };
}
