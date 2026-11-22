import { beforeEach, describe, expect, it, vi } from 'vitest';

const mem = vi.hoisted(() => new Map<string, unknown>());
vi.mock('../../utils/storage', () => ({
  storage: {
    get: (k: string, d: unknown = null) => (mem.has(k) ? mem.get(k) : d),
    set: (k: string, v: unknown) => { mem.set(k, v); },
  },
}));

import {
  AUTO_STORE_KEY, addAutoStoreKeep, getAutoStoreSettings, isStorageSwitchOn, onAutoStoreSettingsChange,
  removeAutoStoreKeep, setAutoStoreEnabled, setAutoStoreStorage,
} from './settings';

describe('autoStore settings (GRD-2.2)', () => {
  beforeEach(() => mem.clear());

  it('off by default, every storage on, empty keep list', () => {
    const s = getAutoStoreSettings();
    expect(s).toEqual({ enabled: false, storages: {}, keep: [] });
    expect(isStorageSwitchOn(s, 'SeedSilo')).toBe(true);
  });

  it('sanitises a damaged value', () => {
    mem.set(AUTO_STORE_KEY, { enabled: 'yes', storages: { SeedSilo: false, ToolShack: 1, '': true }, keep: ['Seed:Carrot', 'Seed:Carrot', 'bad', 7] });
    expect(getAutoStoreSettings()).toEqual({ enabled: false, storages: { SeedSilo: false }, keep: ['Seed:Carrot'] });
  });

  it('writes persist and notify listeners; unsubscribe stops them', () => {
    const cb = vi.fn();
    const off = onAutoStoreSettingsChange(cb);
    setAutoStoreEnabled(true);
    setAutoStoreStorage('DecorShed', false);
    expect(getAutoStoreSettings()).toEqual({ enabled: true, storages: { DecorShed: false }, keep: [] });
    expect(cb).toHaveBeenCalledTimes(2);
    off();
    setAutoStoreEnabled(false);
    expect(cb).toHaveBeenCalledTimes(2);
  });

  it('keep list add/remove: no duplicates, bad entries refused', () => {
    expect(addAutoStoreKeep('Tool:WateringCan')).toBe(true);
    expect(addAutoStoreKeep('Tool:WateringCan')).toBe(false);
    expect(addAutoStoreKeep('nocolon')).toBe(false);
    expect(getAutoStoreSettings().keep).toEqual(['Tool:WateringCan']);
    expect(removeAutoStoreKeep('Tool:WateringCan')).toBe(true);
    expect(removeAutoStoreKeep('Tool:WateringCan')).toBe(false);
    expect(getAutoStoreSettings().keep).toEqual([]);
  });
});
