// src/websocket/validation.ts
// Payload type declarations + primitive validators used by api.ts's
// validatePayload / getThrottleKey. Extracted verbatim from api.ts (2026-08-28)
// to keep it under the file-size limit; the switch bodies stay in api.ts
// because the QPM FULL PRIVATE overlay anchors on them.

export type PlacePetPayload = {
  itemId: string;
  position: { x: number; y: number };
  tileType: string;
  localTileIndex: number;
};

export type PlayerPositionPayload = {
  position: { x: number; y: number };
};

export type RetrievePayload = { itemId: string; storageId: string; toInventoryIndex?: number; quantity?: number };
export type PutInStoragePayload = { itemId: string; storageId: string; toStorageIndex?: number; quantity?: number };
export type PickupPetPayload = { petId: string };
export type SwapPayload = { petSlotId: string; petInventoryId: string };
export type SwapFromStoragePayload = { petSlotId: string; storagePetId: string; storageId: string };
export type PetTeamEmblemPayload =
  | { type: 'number'; number: number }
  | { type: 'pet'; petSpecies: string }
  | { type: 'icon'; icon: string };
// Game ≥ v1091 (PR 3668 order-prediction migration): creates mint the team id
// client-side and flag `isCreate` — `teamId: null` is rejected as invalid_message.
// The server is one shared deployment, so this shape is correct for every client
// build. Verified live main-BCG8Xvxb.js.
export type SavePetTeamPayload = { teamId: string; isCreate: boolean; name: string; petIds: string[] };
export type MovePetTeamPayload = { movePetTeamId: string; toPetTeamIndex: number };
export type SetPetTeamEmblemPayload = { teamId: string; emblem: PetTeamEmblemPayload };

export const PET_TEAM_ICON_IDS = new Set([
  'rainbow', 'gold', 'thunder', 'dawn', 'amber', 'wet', 'chilled', 'frozen', 'coin', 'egg',
]);

/** V16 unified shop purchase payload. itemType values: 'Seed'|'Egg'|'Tool'|'Decor'. */
// v1361 QuinoaCanvas schema: viewMode picklist ['list','grid'] (required);
// quantity optional integer >= 1, no max. The game omits it for a single unit.
export type PurchaseShopItemPayload = {
  shop: string;
  viewMode: 'list' | 'grid';
  item: { itemType: string } & Record<string, unknown>;
  quantity?: number;
};

export function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function isValidPurchaseShopItem(p: PurchaseShopItemPayload): boolean {
  return isNonEmptyString(p.shop)
    && (p.viewMode === 'list' || p.viewMode === 'grid')
    && !!p.item && isNonEmptyString(p.item.itemType)
    && (p.quantity === undefined || (Number.isInteger(p.quantity) && p.quantity >= 1));
}

const isIndex = (v: unknown): boolean => typeof v === 'number' && Number.isInteger(v) && v >= 0;

// Live 2118 schema: {slot: number, growSlotId: number, locked: boolean}; slot = the dirt tile's
// localTileIndex (no tile type on the wire), growSlotId = GrowSlot.slotId. A set, not a toggle.
export function isValidSetGrowSlotLock(p: Record<string, unknown>): boolean {
  return isIndex(p.slot) && isIndex(p.growSlotId) && typeof p.locked === 'boolean';
}

export type LogItemTarget =
  | { kind: 'growSlot'; slot: number; slotsIndex: number }
  | { kind: 'petSlot'; petId: string }
  | { kind: 'inventoryItem'; itemId: string }
  | { kind: 'displayedCrop'; tileType: string; localTileIndex: number; cropId: string }
  | { kind: 'pottedCrop'; itemId: string; slotId: number };

const asRecord = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null;

// Live schema (mountQuinoaCanvas chunk, read 2026-11-23) = beta pr-4669 messages.ts:483-506. The target
// is a variant on `kind`: `growSlot` addresses a crop exactly like HarvestCrop (slot = dirt tile index).
export function isValidLogItem(p: Record<string, unknown>): boolean {
  const t = asRecord(p.target);
  if (!t) return false;
  switch (t.kind) {
    case 'growSlot': return isIndex(t.slot) && isIndex(t.slotsIndex);
    case 'petSlot': return isNonEmptyString(t.petId);
    case 'inventoryItem': return isNonEmptyString(t.itemId);
    case 'displayedCrop': return isNonEmptyString(t.tileType) && isIndex(t.localTileIndex) && isNonEmptyString(t.cropId);
    case 'pottedCrop': return isNonEmptyString(t.itemId) && isIndex(t.slotId);
    default: return false;
  }
}

/** One throttle bucket per subject, so logging different subjects back to back is never throttled. */
export function logItemThrottleKey(p: Record<string, unknown>): string {
  const t = asRecord(p.target) ?? {};
  const parts = [t.kind, t.slot ?? t.petId ?? t.itemId ?? t.cropId, t.slotsIndex ?? t.slotId ?? t.localTileIndex];
  return `LogItem:${parts.map((v) => String(v ?? '')).join(':')}`;
}
