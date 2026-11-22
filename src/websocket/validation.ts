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
