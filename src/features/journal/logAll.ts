// DAT-1.3 Log all (spec §3.3): GRD-9 runner shape (seedDisposal/runner.ts), one awaited LogItem per subject,
// Stop and the Camera checked before every send. PD-A: the Camera must be in the bag, the game's own rule for
// its camera handover (beta acceptNpcVisitGift.ts:58-83, reject code `camera_in_storage` messages.ts:1364).

import { isGameStateReady, readSync } from '../../core/gameState';
import { sendRoomAction } from '../../websocket/api';
import { settleRoomAction, type RoomActionVerdict } from '../../websocket/sendOutcome';
import type { LogItemTarget } from '../../websocket/validation';
import { getJournalSubjects, isJournalSubjectRipe, type JournalSubject } from './photoSubjects';

/** The Camera shutter's cooldown (beta cameraTool/CameraOverlaySystem.ts:194). */
export const LOG_ALL_GAP_MS = 1_300;
export const LOG_ALL_MAX_RETRIES = 5;

const asRecord = (v: unknown): Record<string, unknown> | null =>
  (v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null);

/** A Camera tool stack in the bag (`inventory.items`), as the game's `findToolStack(items, 'Camera')`. */
export function hasCameraInBag(inventory: unknown): boolean {
  const items = asRecord(inventory)?.items;
  return Array.isArray(items) && items.some((raw) => {
    const item = asRecord(raw);
    return item?.itemType === 'Tool' && item.toolId === 'Camera';
  });
}

/** Ripe subjects in list order, each kept only while it adds a variant or ability no earlier pick adds. */
export function planLogAll(subjects: readonly JournalSubject[], nowMs: number): JournalSubject[] {
  const claimed = new Set<string>();
  const plan: JournalSubject[] = [];
  for (const subject of subjects) {
    if (!isJournalSubjectRipe(subject, nowMs)) continue;
    const page = `${subject.journalType}:${subject.species}`;
    const adds = [
      ...subject.newVariants.map((v) => `${page}:variant:${v}`),
      ...(subject.newAbilities ?? []).map((a) => `${page}:ability:${a}`),
    ].filter((key) => !claimed.has(key));
    if (adds.length === 0) continue;
    for (const key of adds) claimed.add(key);
    plan.push(subject);
  }
  return plan;
}

export interface LogAllProgress {
  readonly done: number;
  readonly total: number;
  readonly species: string;
}

export interface LogAllDeps {
  log(target: LogItemTarget): Promise<RoomActionVerdict>;
  hasCamera(): boolean;
  now(): number;
  sleep(ms: number): Promise<void>;
  shouldStop(): boolean;
  onProgress(progress: LogAllProgress): void;
}

/** `refused`: a definite server or guard no; `unconfirmed`: no answer, so the run stops rather than guess. */
export type LogAllEnd = 'done' | 'stopped' | 'refused' | 'unconfirmed' | 'notSent' | 'noCamera';

export interface LogAllResult {
  readonly logged: number;
  readonly total: number;
  readonly end: LogAllEnd;
  /** The subject and code behind a non-`done` end. */
  readonly species?: string;
  readonly code?: string;
}

export async function runLogAll(plan: readonly JournalSubject[], deps: LogAllDeps): Promise<LogAllResult> {
  const total = plan.length;
  let logged = 0;
  let lastSendAt = Number.NEGATIVE_INFINITY;
  const finish = (end: LogAllEnd, subject?: JournalSubject, code?: string): LogAllResult =>
    ({ logged, total, end, ...(subject && { species: subject.species }), ...(code !== undefined && { code }) });

  for (const subject of plan) {
    // A not-sent / not-applied LogItem changed nothing, so the same send is safe again.
    for (let tries = 0; ; tries++) {
      if (deps.shouldStop()) return finish('stopped', subject);
      if (!deps.hasCamera()) return finish('noCamera', subject);
      const wait = lastSendAt + LOG_ALL_GAP_MS - deps.now();
      if (wait > 0) {
        await deps.sleep(wait);
        if (deps.shouldStop()) return finish('stopped', subject);
      }
      lastSendAt = deps.now();
      const verdict = await deps.log(subject.target);
      if (verdict.outcome === 'ok') break;
      if (verdict.outcome === 'notSent' && tries < LOG_ALL_MAX_RETRIES) continue;
      return finish(verdict.outcome === 'unknown' ? 'unconfirmed' : verdict.outcome, subject, verdict.code);
    }
    logged++;
    deps.onProgress({ done: logged, total, species: subject.species });
  }
  return finish('done');
}

// Awaited one at a time, so the per-subject throttle gap is skipped; LOG_ALL_GAP_MS paces the run.
const AWAITED = { skipThrottle: true } as const;

let active: { stopRequested: boolean } | null = null;
const progressListeners = new Set<(progress: LogAllProgress) => void>();
const finishListeners = new Set<(result: LogAllResult) => void>();

function emit<T>(listeners: Set<(value: T) => void>, value: T): void {
  for (const cb of [...listeners]) {
    try { cb(value); } catch { /* a UI listener must not stop the run */ }
  }
}

export function isJournalCameraInBag(): boolean {
  return isGameStateReady() && hasCameraInBag(readSync('inventory'));
}

/** Writes the real journal. Only the card's Log all button or a maintainer console call runs it. */
export async function runJournalLogAll(): Promise<{ plan: JournalSubject[]; result: LogAllResult } | { busy: true }> {
  if (active) return { busy: true };
  const run = { stopRequested: false };
  active = run;
  try {
    const plan = planLogAll(getJournalSubjects(), Date.now());
    const result = await runLogAll(plan, {
      log: (target) => settleRoomAction(sendRoomAction('LogItem', { target }, AWAITED)),
      hasCamera: isJournalCameraInBag,
      now: () => Date.now(),
      sleep: (ms) => new Promise<void>((resolve) => { setTimeout(resolve, ms); }),
      shouldStop: () => run.stopRequested,
      onProgress: (progress) => emit(progressListeners, progress),
    });
    emit(finishListeners, result);
    return { plan, result };
  } finally {
    active = null;
  }
}

export function stopJournalLogAll(): void {
  if (active) active.stopRequested = true;
}

export function isJournalLogAllRunning(): boolean {
  return active !== null;
}

export function onJournalLogAllProgress(cb: (progress: LogAllProgress) => void): () => void {
  progressListeners.add(cb);
  return () => { progressListeners.delete(cb); };
}

export function onJournalLogAllFinish(cb: (result: LogAllResult) => void): () => void {
  finishListeners.add(cb);
  return () => { finishListeners.delete(cb); };
}
