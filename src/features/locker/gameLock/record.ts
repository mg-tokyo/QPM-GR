import { storage } from '../../../utils/storage';

export const GAME_LOCKS_KEY = 'qpm.locker.gameLocks.v1';

type SavedLocks = Record<string, { owned: string[] }>;

// Hand-unlocked slots: session only, cleared by the runner on a Locker config or identity change (D3).
const releasedByPlayer = new Map<string, Set<string>>();

function readMap(): SavedLocks {
  const saved = storage.get<unknown>(GAME_LOCKS_KEY, null);
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {};
  const out: SavedLocks = {};
  for (const [playerId, entry] of Object.entries(saved as Record<string, unknown>)) {
    const owned = entry && typeof entry === 'object' ? (entry as { owned?: unknown }).owned : undefined;
    if (Array.isArray(owned)) out[playerId] = { owned: owned.filter((id): id is string => typeof id === 'string') };
  }
  return out;
}

export function loadOwned(playerId: string): Set<string> {
  return new Set(readMap()[playerId]?.owned ?? []);
}

export function saveOwned(playerId: string, ids: Iterable<string>): void {
  const owned = [...new Set(ids)].sort();
  const map = readMap();
  if (owned.length === 0) {
    if (!(playerId in map)) return;
    delete map[playerId];
  } else {
    map[playerId] = { owned };
  }
  storage.set(GAME_LOCKS_KEY, map);
}

export function getReleased(playerId: string): ReadonlySet<string> {
  return releasedByPlayer.get(playerId) ?? new Set<string>();
}

export function setReleased(playerId: string, ids: Iterable<string>): void {
  const next = new Set(ids);
  if (next.size === 0) releasedByPlayer.delete(playerId);
  else releasedByPlayer.set(playerId, next);
}

export function forgetReleased(): void {
  releasedByPlayer.clear();
}
