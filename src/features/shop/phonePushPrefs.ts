// Phone-push choices and the last sync's result (ALR-8.3). Night stages are a QPM preference;
// the result is per player because the push list belongs to the account.

import { storage } from '../../utils/storage';
import type { PhonePushResult } from './phonePushSync';

export const PHONE_PUSH_PREFS_KEY = 'qpm.restock.phonePush.prefs.v1';
export const PHONE_PUSH_LAST_KEY = 'qpm.restock.phonePush.last.v1';

export interface PhonePushLast {
  at: number;
  /** A check that found nothing to change counts as a sync; nothing was sent. */
  upToDate: boolean;
  result: PhonePushResult;
}

const listeners = new Set<() => void>();

function emit(): void {
  for (const cb of [...listeners]) cb();
}

/** Fires after a night-stage choice or a sync result is saved. */
export function onPhonePushChange(cb: () => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

export function getNightStages(): string[] {
  const saved = storage.get<{ nightStages?: unknown } | null>(PHONE_PUSH_PREFS_KEY, null);
  const stages = saved && typeof saved === 'object' ? saved.nightStages : null;
  return Array.isArray(stages) ? stages.filter((s): s is string => typeof s === 'string') : [];
}

export function setNightStage(stage: string, on: boolean): void {
  const next = new Set(getNightStages());
  if (on) next.add(stage); else next.delete(stage);
  storage.set(PHONE_PUSH_PREFS_KEY, { nightStages: [...next] });
  emit();
}

function readLastMap(): Record<string, unknown> {
  const saved = storage.get<Record<string, unknown> | null>(PHONE_PUSH_LAST_KEY, null);
  return saved && typeof saved === 'object' ? saved : {};
}

function isLast(value: unknown): value is PhonePushLast {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<PhonePushLast>;
  const r = v.result;
  return typeof v.at === 'number' && typeof v.upToDate === 'boolean' && !!r && typeof r === 'object'
    && Array.isArray(r.added) && Array.isArray(r.removed) && Array.isArray(r.skipped);
}

export function getLastSync(playerId: string): PhonePushLast | null {
  const entry = readLastMap()[playerId];
  return isLast(entry) ? entry : null;
}

export function saveLastSync(playerId: string, result: PhonePushResult, upToDate: boolean, at: number = Date.now()): void {
  const entry: PhonePushLast = { at, upToDate, result };
  storage.set(PHONE_PUSH_LAST_KEY, { ...readLastMap(), [playerId]: entry });
  emit();
}
