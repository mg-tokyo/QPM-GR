import { afterEach, describe, expect, it } from 'vitest';
import { pendingOwnershipConfirmations } from './alertState';
import { isRestockAutoStorePending } from './autoStoreClaim';
import type { PendingOwnershipConfirmation } from './types';

const pending = (key: string, autoStoreStorageId: string | null): PendingOwnershipConfirmation =>
  ({ key, autoStoreStorageId } as unknown as PendingOwnershipConfirmation);

describe('isRestockAutoStorePending (GRD-2.3)', () => {
  afterEach(() => { pendingOwnershipConfirmations.clear(); });

  it('a pending buy with a storage target claims the bag stack of that item', () => {
    pendingOwnershipConfirmations.set('seed:carrot', pending('seed:carrot', 'SeedSilo'));
    expect(isRestockAutoStorePending('Seed', 'Carrot')).toBe(true);
    expect(isRestockAutoStorePending('Seed', 'Tomato')).toBe(false);
    expect(isRestockAutoStorePending('Tool', 'Carrot')).toBe(false);
  });

  it('no claim without a storage target or without a pending buy', () => {
    expect(isRestockAutoStorePending('Seed', 'Carrot')).toBe(false);
    pendingOwnershipConfirmations.set('seed:carrot', pending('seed:carrot', null));
    expect(isRestockAutoStorePending('Seed', 'Carrot')).toBe(false);
  });
});
