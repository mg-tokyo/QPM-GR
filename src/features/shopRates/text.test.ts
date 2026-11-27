import { describe, expect, it, vi } from 'vitest';
import type { RestockItem } from '../../utils/restock/dataService';

vi.mock('../../catalogs/shopEligibility', () => ({ getItemCatalogRarity: () => null }));

const { rateTextFor, tileItemId } = await import('./text');

const row = (itemId: string, current: number | null, appearance: number | null = null): RestockItem =>
  ({ item_id: itemId, shop_type: 'seed', current_probability: current, appearance_rate: appearance }) as RestockItem;
const celestial = (id: string): boolean => id === 'Starweaver';

describe('tileItemId', () => {
  it('reads the item id from a grid tile label', () => {
    expect(tileItemId('ShopItemTile(Starweaver)')).toBe('Starweaver');
  });
  it('ignores other labels', () => {
    expect(tileItemId('ShopShelfLabel')).toBeNull();
    expect(tileItemId('ShopItemTile()')).toBeNull();
    expect(tileItemId(undefined)).toBeNull();
  });
});

describe('rateTextFor', () => {
  it('gives no line for an item that is not Celestial', () => {
    expect(rateTextFor('seed', 'Carrot', [row('Carrot', 0.5)], celestial)).toBeNull();
  });
  it('gives no line when the restock data has no rate', () => {
    expect(rateTextFor('seed', 'Starweaver', null, celestial)).toBeNull();
    expect(rateTextFor('seed', 'Starweaver', [], celestial)).toBeNull();
    expect(rateTextFor('seed', 'Starweaver', [row('Starweaver', null)], celestial)).toBeNull();
    expect(rateTextFor('seed', 'Starweaver', [row('Starweaver', 0)], celestial)).toBeNull();
  });
  it('formats the rate the way the Shop Restock window does', () => {
    expect(rateTextFor('seed', 'Starweaver', [row('Starweaver', 0.0123)], celestial)).toBe('1.23%');
    expect(rateTextFor('seed', 'Starweaver', [row('Starweaver', null, 0.25)], celestial)).toBe('25.0%');
  });
  it('only matches rows from the same shop', () => {
    const other = { ...row('Starweaver', 0.5), shop_type: 'egg' };
    expect(rateTextFor('seed', 'Starweaver', [other], celestial)).toBeNull();
  });
});
