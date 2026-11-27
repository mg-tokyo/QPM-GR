// GRD-9 planner (spec §3): which seeds a disposal run throws and how many come out of storage first.
// Pure: the caller passes the inventory and lookups; nothing is read or sent here.

import { inventoryItemId, storageIdOf } from '../../store/bagRoom';
import { isRecord } from '../../utils/typeGuards';

export interface SeedRow {
  readonly species: string;
  readonly bag: number;
  /** Count in `storageId`, the first storage holding the species (the Seed Silo in practice). */
  readonly stored: number;
  readonly storageId: string | null;
}

export interface DisposalStep {
  readonly species: string;
  readonly amount: number;
  /** Taken from `storageId` into the bag before the first throw. */
  readonly pull: number;
  readonly storageId: string | null;
}

export type DisposalSkipReason = 'favourite' | 'notOwned' | 'bagFull';

export interface DisposalPlan {
  readonly steps: readonly DisposalStep[];
  readonly skips: readonly { readonly species: string; readonly reason: DisposalSkipReason }[];
  readonly total: number;
}

export interface DisposalPlanContext {
  /** Favourited inventory ids; a seed stack's is its species (S §2a L5). */
  readonly favourites: ReadonlySet<string>;
  /** True when a seed stack of this species would find no bag slot. */
  readonly isBagFull: (species: string) => boolean;
}

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

// Produce carries `species` too, so only `itemType: 'Seed'` stacks count (S §2a L8).
function seedCounts(items: unknown[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of items) {
    if (!isRecord(item) || item.itemType !== 'Seed' || 'id' in item) continue;
    const species = inventoryItemId(item);
    if (typeof species !== 'string' || species.length === 0) continue;
    const quantity = typeof item.quantity === 'number' && Number.isFinite(item.quantity) ? item.quantity : 1;
    counts.set(species, (counts.get(species) ?? 0) + quantity);
  }
  return counts;
}

export function bagSeedCount(inventory: unknown, species: string): number {
  return isRecord(inventory) ? seedCounts(listOf(inventory.items)).get(species) ?? 0 : 0;
}

/** Every owned, non-favourited seed species, bag stacks first, then storage-only species. */
export function readSeedRows(inventory: unknown, favourites: ReadonlySet<string>): SeedRow[] {
  if (!isRecord(inventory)) return [];
  const bag = seedCounts(listOf(inventory.items));
  const stored = new Map<string, { storageId: string; count: number }>();
  for (const entry of listOf(inventory.storages)) {
    if (!isRecord(entry)) continue;
    const storageId = storageIdOf(entry);
    if (!storageId) continue;
    for (const [species, count] of seedCounts(listOf(entry.items))) {
      if (!stored.has(species)) stored.set(species, { storageId, count });
    }
  }
  const rows: SeedRow[] = [];
  for (const species of new Set([...bag.keys(), ...stored.keys()])) {
    if (favourites.has(species)) continue;
    const held = stored.get(species);
    rows.push({ species, bag: bag.get(species) ?? 0, stored: held?.count ?? 0, storageId: held?.storageId ?? null });
  }
  return rows;
}

/** `want` maps species → seeds to throw; amounts are floored and capped at bag + storage. */
export function planDisposal(
  rows: readonly SeedRow[],
  want: Readonly<Record<string, number>>,
  ctx: DisposalPlanContext,
): DisposalPlan {
  const steps: DisposalStep[] = [];
  const skips: { species: string; reason: DisposalSkipReason }[] = [];
  for (const [species, requested] of Object.entries(want)) {
    const asked = Number.isFinite(requested) ? Math.floor(requested) : 0;
    if (asked <= 0) continue;
    if (ctx.favourites.has(species)) { skips.push({ species, reason: 'favourite' }); continue; }
    const row = rows.find((r) => r.species === species);
    const owned = row ? row.bag + row.stored : 0;
    if (!row || owned <= 0) { skips.push({ species, reason: 'notOwned' }); continue; }
    const amount = Math.min(asked, owned);
    const pull = Math.max(0, amount - row.bag);
    if (pull > 0 && row.bag === 0 && ctx.isBagFull(species)) { skips.push({ species, reason: 'bagFull' }); continue; }
    steps.push({ species, amount, pull, storageId: pull > 0 ? row.storageId : null });
  }
  return { steps, skips, total: steps.reduce((sum, s) => sum + s.amount, 0) };
}
