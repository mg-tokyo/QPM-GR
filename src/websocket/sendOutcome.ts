import type { WebSocketSendFailureReason, WebSocketSendResult } from './api';

/**
 * `notSent`: never reached the server, or the server dropped it unapplied, so a resend is safe.
 * `unknown`: legacy send or result timeout; the caller settles it from game state.
 */
export type RoomActionOutcome = 'ok' | 'refused' | 'notSent' | 'unknown';

export interface RoomActionVerdict {
  readonly outcome: RoomActionOutcome;
  /** The send failure reason or the server's result code, when there is one. */
  readonly code?: string;
}

// Same split as autoStore/service.ts:12-13 and locker/gameLock/service.ts:12-13.
const NOT_SENT_REASONS = new Set<WebSocketSendFailureReason>(['throttled', 'no_connection', 'session_not_ready', 'send_failed']);
const NOT_APPLIED_CODES = new Set(['rate_limited', 'dropped_stale', 'invalid_sequence']);

export async function settleRoomAction(sent: WebSocketSendResult): Promise<RoomActionVerdict> {
  if (!sent.ok) {
    const code = sent.reason ?? 'send_failed';
    return { outcome: sent.reason && NOT_SENT_REASONS.has(sent.reason) ? 'notSent' : 'refused', code };
  }
  if (!sent.awaitResult) return { outcome: 'unknown' };
  try {
    const result = await sent.awaitResult();
    if (result.ok) return { outcome: 'ok' };
    const code = typeof result.code === 'string' ? result.code : 'rejected';
    if (NOT_APPLIED_CODES.has(code)) return { outcome: 'notSent', code };
    return { outcome: code === 'handler_error' ? 'unknown' : 'refused', code };
  } catch {
    return { outcome: 'unknown', code: 'timeout' };
  }
}
