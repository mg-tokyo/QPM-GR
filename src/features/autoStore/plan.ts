// GRD-2 planner (spec §3): which bag arrivals go to the storage already holding their stack, and how many.
// Pure: the caller passes snapshots, settings and lookups; nothing is read or sent here.

import { inventoryItemId, refKey, ringKeys, storageIdOf } from '../../store/bagRoom';
import { isRecord } from '../../utils/typeGuards';
import { isStorageSwitchOn, type AutoStoreSettings } from './settings';

/** D1: a storage drop this recent marks the bag rise as a take-out (Aries `autoStore.ts:17-18`). */
export const TAKE_OUT_WINDOW_MS = 2_000;

export interface StackRef {
  readonly itemType: string;
  /** MoveItem item id of a stack: seed species, toolId or decorId. */
  readonly itemId: string;
}

export interface Snapshot {
  /** Stack counts in the bag by `<itemType>:<itemId>`; unique items (own `id`) are left out. */
  readonly bag: ReadonlyMap<string, number>;
  /** Storage id → stack counts, in the inventory's storage order. */
  readonly storages: ReadonlyMap<string, ReadonlyMap<string, number>>;
  readonly refs: ReadonlyMap<string, StackRef>;
  /** Tool Pouch pins, same key form. */
  readonly pinned: ReadonlySet<string>;
}

export interface PlannerMemory {
  /** Key → time of its last storage drop. */
  readonly drops: Map<string, number>;
  /** Key → `bag/stored` counts at a refusal; blocked while they hold. */
  readonly blocked: Map<string, string>;
}

export interface PlanContext {
  readonly nowMs: number;
  readonly settings: AutoStoreSettings;
  /** Inventory item ids the player favourited (a stack's is its kind id). */
  readonly favourites: ReadonlySet<string>;
  readonly heldItemId: string | null;
  /** A restock-alert purchase already stores this stack (spec F10). */
  readonly isClaimed: (ref: StackRef) => boolean;
  /** Per-stack cap in a storage, null = none (only tools carry one, spec F9). */
  readonly capOf: (ref: StackRef) => number | null;
}

export interface PlannedMove extends StackRef {
  readonly key: string;
  readonly storageId: string;
  readonly quantity: number;
  readonly rise: number;
}

export type SkipReason =
  | 'takenOut' | 'noStack' | 'storageOff' | 'keep' | 'favourite' | 'held' | 'pinned' | 'claimed' | 'blocked' | 'full';

export interface PlanSkip extends StackRef {
  readonly key: string;
  readonly reason: SkipReason;
  readonly rise: number;
  readonly storageId: string | null;
}

export interface PlanResult {
  readonly moves: readonly PlannedMove[];
  readonly skips: readonly PlanSkip[];
}

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

function countStacks(items: unknown[], counts: Map<string, number>, refs: Map<string, StackRef>): void {
  for (const item of items) {
    if (!isRecord(item) || 'id' in item || typeof item.itemType !== 'string') continue;
    const itemId = inventoryItemId(item);
    if (typeof itemId !== 'string' || itemId.length === 0) continue;
    const key = refKey(item.itemType, itemId);
    const quantity = typeof item.quantity === 'number' && Number.isFinite(item.quantity) ? item.quantity : 1;
    counts.set(key, (counts.get(key) ?? 0) + quantity);
    if (!refs.has(key)) refs.set(key, { itemType: item.itemType, itemId });
  }
}

/** Null when the inventory has not loaded (no item list). */
export function takeSnapshot(inventory: unknown): Snapshot | null {
  if (!isRecord(inventory) || !Array.isArray(inventory.items)) return null;
  const refs = new Map<string, StackRef>();
  const bag = new Map<string, number>();
  countStacks(inventory.items, bag, refs);
  const storages = new Map<string, Map<string, number>>();
  for (const entry of listOf(inventory.storages)) {
    if (!isRecord(entry)) continue;
    const storageId = storageIdOf(entry);
    if (!storageId || storages.has(storageId)) continue;
    const counts = new Map<string, number>();
    countStacks(listOf(entry.items), counts, refs);
    storages.set(storageId, counts);
  }
  return { bag, storages, refs, pinned: ringKeys(inventory) };
}

export function createPlannerMemory(): PlannerMemory {
  return { drops: new Map(), blocked: new Map() };
}

function storedTotal(snapshot: Snapshot, key: string): number {
  let total = 0;
  for (const counts of snapshot.storages.values()) total += counts.get(key) ?? 0;
  return total;
}

const countsSignature = (snapshot: Snapshot, key: string): string =>
  `${snapshot.bag.get(key) ?? 0}/${storedTotal(snapshot, key)}`;

/** A refused move: the key waits until its bag or storage count changes. */
export function noteRefused(memory: PlannerMemory, key: string, snapshot: Snapshot): void {
  memory.blocked.set(key, countsSignature(snapshot, key));
}

function targetStorage(snapshot: Snapshot, key: string): { storageId: string; stored: number } | null {
  for (const [storageId, counts] of snapshot.storages) {
    const stored = counts.get(key) ?? 0;
    if (stored > 0) return { storageId, stored };
  }
  return null;
}

function updateMemory(prev: Snapshot, now: Snapshot, memory: PlannerMemory, nowMs: number): void {
  for (const [key, at] of memory.drops) {
    if (nowMs - at > TAKE_OUT_WINDOW_MS) memory.drops.delete(key);
  }
  const keys = new Set<string>([...prev.refs.keys(), ...now.refs.keys()]);
  for (const key of keys) {
    if (storedTotal(now, key) < storedTotal(prev, key)) memory.drops.set(key, nowMs);
  }
  for (const [key, signature] of memory.blocked) {
    if (countsSignature(now, key) !== signature) memory.blocked.delete(key);
  }
}

function skipReason(now: Snapshot, key: string, ref: StackRef, ctx: PlanContext, memory: PlannerMemory): SkipReason | null {
  if (ctx.settings.keep.includes(key)) return 'keep';
  if (ctx.favourites.has(ref.itemId)) return 'favourite';
  if (ctx.heldItemId === ref.itemId) return 'held';
  if (now.pinned.has(key)) return 'pinned';
  if (ctx.isClaimed(ref)) return 'claimed';
  if (memory.blocked.has(key)) return 'blocked';
  return null;
}

/**
 * One pass: every stack whose bag count rose since `prev` is planned or skipped. The caller makes `now`
 * the next `prev` whatever happens, so a skipped rise is never stored later (D1 new arrivals only).
 * `prev` null = first look after start: baseline only.
 */
export function planPass(prev: Snapshot | null, now: Snapshot, memory: PlannerMemory, ctx: PlanContext): PlanResult {
  if (!prev) return { moves: [], skips: [] };
  updateMemory(prev, now, memory, ctx.nowMs);
  const moves: PlannedMove[] = [];
  const skips: PlanSkip[] = [];
  for (const [key, count] of now.bag) {
    const rise = count - (prev.bag.get(key) ?? 0);
    const ref = now.refs.get(key);
    if (rise <= 0 || !ref) continue;
    const skip = (reason: SkipReason, storageId: string | null): void => {
      skips.push({ key, ...ref, reason, rise, storageId });
    };
    if (memory.drops.has(key)) { skip('takenOut', null); continue; }
    const target = targetStorage(now, key);
    if (!target) { skip('noStack', null); continue; }
    if (!isStorageSwitchOn(ctx.settings, target.storageId)) { skip('storageOff', target.storageId); continue; }
    const reason = skipReason(now, key, ref, ctx, memory);
    if (reason) { skip(reason, target.storageId); continue; }
    const cap = ctx.capOf(ref);
    const room = cap == null ? Infinity : cap - target.stored;
    if (room <= 0) { skip('full', target.storageId); continue; }
    moves.push({ key, ...ref, storageId: target.storageId, quantity: Math.min(rise, room), rise });
  }
  return { moves, skips };
}
