import { pendingOwnershipConfirmations } from './alertState';
import { resolveOwnershipKey } from './ownershipBaseline';
import { normalizeShopType, toCanonicalKey } from './ownershipCounts';

/** GRD-2: a pending restock-alert purchase will store this stack itself, so the general auto-store leaves it. */
export function isRestockAutoStorePending(itemType: string, itemId: string): boolean {
  if (pendingOwnershipConfirmations.size === 0) return false;
  const shopType = normalizeShopType(itemType);
  if (!shopType) return false;
  // Same key space as the bag counts the restock path stores from (ownershipCounts.ts:60 getInventoryItemKey).
  const key = toCanonicalKey(shopType, itemId);
  for (const pending of pendingOwnershipConfirmations.values()) {
    if (pending.autoStoreStorageId && resolveOwnershipKey(pending.key) === key) return true;
  }
  return false;
}
