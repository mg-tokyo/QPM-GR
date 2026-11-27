import { getBagLimit } from '../../catalogs/logic/bagLimitCatalog';
import { readSync, subscribe } from '../../core/gameState';
import { isBagFullFor } from '../../store/bagRoom';
import { getFavoritedItemIds } from '../../store/inventory';
import { sendRoomAction } from '../../websocket/api';
import { settleRoomAction, type RoomActionVerdict } from '../../websocket/sendOutcome';
import { bagSeedCount, planDisposal, readSeedRows, type DisposalPlan, type SeedRow } from './plan';
import { runDisposal, type DisposalProgress, type DisposalResult } from './runner';

// Every send is awaited before the next, so the per-species 100 ms gap is skipped; the global budget still applies.
const AWAITED = { skipThrottle: true } as const;

let active: { stopRequested: boolean } | null = null;
let last: DisposalResult | null = null;
const progressListeners = new Set<(progress: DisposalProgress) => void>();
const finishListeners = new Set<(result: DisposalResult) => void>();

const wish = (species: string): Promise<RoomActionVerdict> =>
  settleRoomAction(sendRoomAction('Wish', { itemId: species }, AWAITED));

// Rewritten to MoveItem on the wire (wireCommand.ts); `quantity` is honoured both ways (S §2a L7, GRD-2 L1).
const take = (species: string, storageId: string, quantity: number): Promise<RoomActionVerdict> =>
  settleRoomAction(sendRoomAction('RetrieveItemFromStorage', { itemId: species, storageId, quantity }, AWAITED));

const put = (species: string, storageId: string, quantity: number): Promise<RoomActionVerdict> =>
  settleRoomAction(sendRoomAction('PutItemInStorage', { itemId: species, storageId, quantity }, AWAITED));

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

function emit<T>(listeners: Set<(value: T) => void>, value: T): void {
  for (const cb of [...listeners]) {
    try { cb(value); } catch { /* a UI listener must not stop the run */ }
  }
}

export function listDisposableSeeds(): SeedRow[] {
  return readSeedRows(readSync('inventory'), getFavoritedItemIds());
}

export function planSeedDisposal(want: Readonly<Record<string, number>>): DisposalPlan {
  const inventory = readSync('inventory');
  const favourites = getFavoritedItemIds();
  return planDisposal(readSeedRows(inventory, favourites), want, {
    favourites,
    isBagFull: (species) => isBagFullFor(inventory, { itemType: 'Seed', id: species }, getBagLimit()),
  });
}

/** Spends real seeds. Only the disposal window's confirmed button or a maintainer console call runs it. */
export async function runSeedDisposal(
  want: Readonly<Record<string, number>>,
): Promise<{ plan: DisposalPlan; result: DisposalResult } | { busy: true }> {
  if (active) return { busy: true };
  const run = { stopRequested: false };
  active = run;
  try {
    const plan = planSeedDisposal(want);
    const result = await runDisposal(plan.steps, {
      wish,
      take,
      put,
      bagCount: (species) => bagSeedCount(readSync('inventory'), species),
      waitFor: waitForInventory,
      sleep: (ms) => new Promise<void>((resolve) => { setTimeout(resolve, ms); }),
      shouldStop: () => run.stopRequested,
      onProgress: (progress) => emit(progressListeners, progress),
    });
    last = result;
    emit(finishListeners, result);
    return { plan, result };
  } finally {
    active = null;
  }
}

/** False when no run is going. */
export function stopSeedDisposal(): boolean {
  if (!active) return false;
  active.stopRequested = true;
  return true;
}

export function isSeedDisposalRunning(): boolean {
  return active !== null;
}

export function getLastSeedDisposal(): DisposalResult | null {
  return last;
}

export function onSeedDisposalProgress(cb: (progress: DisposalProgress) => void): () => void {
  progressListeners.add(cb);
  return () => { progressListeners.delete(cb); };
}

export function onSeedDisposalFinish(cb: (result: DisposalResult) => void): () => void {
  finishListeners.add(cb);
  return () => { finishListeners.delete(cb); };
}
