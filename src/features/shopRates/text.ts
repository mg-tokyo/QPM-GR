import { getItemCatalogRarity } from '../../catalogs/shopEligibility';
import { canonicalItemId, getItemProbability, type RestockItem } from '../../utils/restock/dataService';
import { ratePercent } from '../../ui/shop/restockWindowFormatters';

// Live grid tile label (seed shop, 2026-11-23); beta grid/ShopItemTile.ts:333-337.
const TILE_PREFIX = 'ShopItemTile(';

export function tileItemId(label: unknown): string | null {
  if (typeof label !== 'string' || !label.startsWith(TILE_PREFIX) || !label.endsWith(')')) return null;
  const id = label.slice(TILE_PREFIX.length, -1);
  return id.length > 0 ? id : null;
}

export function isCelestialByCatalog(itemId: string): boolean {
  return getItemCatalogRarity(itemId)?.toLowerCase() === 'celestial';
}

/** The Shop Restock window's chance per restock for a Celestial item; null when not Celestial or no rate is known. */
export function rateTextFor(
  shopType: string,
  itemId: string,
  rows: readonly RestockItem[] | null,
  isCelestial: (itemId: string) => boolean = isCelestialByCatalog,
): string | null {
  if (!rows || !isCelestial(itemId)) return null;
  const want = canonicalItemId(shopType, itemId);
  const row = rows.find((r) => r.shop_type === shopType && canonicalItemId(shopType, r.item_id) === want);
  const rate = row ? getItemProbability(row) : null;
  return rate === null || rate <= 0 ? null : ratePercent(rate);
}
