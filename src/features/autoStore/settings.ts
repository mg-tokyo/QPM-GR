import { storage } from '../../utils/storage';
import { isRecord } from '../../utils/typeGuards';

export const AUTO_STORE_KEY = 'qpm.autoStore.v1';

export interface AutoStoreSettings {
  readonly enabled: boolean;
  /** Per-storage switch by storage id (decorId); a storage missing here is on. */
  readonly storages: Readonly<Record<string, boolean>>;
  /** Keep-in-bag entries as `<itemType>:<kindId>` (bagRoom `refKey`). */
  readonly keep: readonly string[];
}

const KEEP_ENTRY = /^[A-Za-z]+:.+$/;

const listeners = new Set<() => void>();

function sanitise(raw: unknown): AutoStoreSettings {
  if (!isRecord(raw)) return { enabled: false, storages: {}, keep: [] };
  const storages: Record<string, boolean> = {};
  if (isRecord(raw.storages)) {
    for (const [id, on] of Object.entries(raw.storages)) {
      if (id.length > 0 && typeof on === 'boolean') storages[id] = on;
    }
  }
  const keep = Array.isArray(raw.keep)
    ? [...new Set(raw.keep.filter((k): k is string => typeof k === 'string' && KEEP_ENTRY.test(k)))]
    : [];
  return { enabled: raw.enabled === true, storages, keep };
}

export function getAutoStoreSettings(): AutoStoreSettings {
  return sanitise(storage.get<unknown>(AUTO_STORE_KEY, null));
}

export function isStorageSwitchOn(settings: AutoStoreSettings, storageId: string): boolean {
  return settings.storages[storageId] !== false;
}

function write(next: AutoStoreSettings): void {
  storage.set(AUTO_STORE_KEY, { enabled: next.enabled, storages: { ...next.storages }, keep: [...next.keep] });
  for (const cb of [...listeners]) {
    try { cb(); } catch { /* a broken listener must not block the others */ }
  }
}

export function setAutoStoreEnabled(enabled: boolean): void {
  write({ ...getAutoStoreSettings(), enabled });
}

export function setAutoStoreStorage(storageId: string, on: boolean): void {
  if (storageId.length === 0) return;
  const current = getAutoStoreSettings();
  write({ ...current, storages: { ...current.storages, [storageId]: on } });
}

export function addAutoStoreKeep(entry: string): boolean {
  const current = getAutoStoreSettings();
  if (!KEEP_ENTRY.test(entry) || current.keep.includes(entry)) return false;
  write({ ...current, keep: [...current.keep, entry] });
  return true;
}

export function removeAutoStoreKeep(entry: string): boolean {
  const current = getAutoStoreSettings();
  if (!current.keep.includes(entry)) return false;
  write({ ...current, keep: current.keep.filter(k => k !== entry) });
  return true;
}

export function onAutoStoreSettingsChange(cb: () => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}
