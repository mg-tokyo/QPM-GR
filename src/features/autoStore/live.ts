import { getToolMaxInventoryQuantity } from '../../catalogs/shopEligibility';
import { readSync } from '../../core/gameState';
import { getFavoritedItemIds } from '../../store/inventory';
import { isRestockAutoStorePending } from '../../ui/shop/restockAlerts/autoStoreClaim';
import { takeSnapshot, type PlanContext, type Snapshot, type StackRef } from './plan';
import { getAutoStoreSettings } from './settings';

export function readLiveSnapshot(): Snapshot | null {
  return takeSnapshot(readSync('inventory'));
}

// Only tools carry a per-stack storage cap (spec F9; beta utils/storageTransfers.ts:112-151).
const capOf = (ref: StackRef): number | null =>
  (ref.itemType === 'Tool' ? getToolMaxInventoryQuantity(ref.itemId) : null);

const isClaimed = (ref: StackRef): boolean => isRestockAutoStorePending(ref.itemType, ref.itemId);

export function liveContext(nowMs: number): PlanContext {
  return {
    nowMs,
    settings: getAutoStoreSettings(),
    favourites: getFavoritedItemIds(),
    heldItemId: readSync('selectedItemId'),
    isClaimed,
    capOf,
  };
}
