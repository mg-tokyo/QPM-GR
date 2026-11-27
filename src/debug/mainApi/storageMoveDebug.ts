import { readSync } from '../../core/gameState';
import { isRecord } from '../../utils/typeGuards';
import { sendRoomAction } from '../../websocket/api';

type StorageId = 'SeedSilo' | 'ToolShack' | 'DecorShed';
type Counts = { bag: number; storage: number | null };

const STORAGE_KEYS = { SeedSilo: 'seedSiloItems', ToolShack: 'toolShackItems', DecorShed: 'decorShedItems' } as const;
// The state patch lands just after the command result; one short wait lets `after` show it.
const SETTLE_MS = 500;

// The game's getInventoryItemId: unique items by instance id, stacks by their dex id.
function matches(raw: unknown, itemId: string, itemType?: string): boolean {
  if (!isRecord(raw)) return false;
  if (itemType !== undefined && raw.itemType !== itemType) return false;
  return raw.id === itemId || raw.species === itemId || raw.toolId === itemId || raw.decorId === itemId;
}

function quantityOf(items: unknown, itemId: string, itemType?: string): number {
  if (!Array.isArray(items)) return 0;
  let total = 0;
  for (const raw of items) {
    if (!matches(raw, itemId, itemType)) continue;
    const q = isRecord(raw) ? raw.quantity : undefined;
    total += typeof q === 'number' ? q : 1;
  }
  return total;
}

// Without itemType a species name also matches Produce of that species (bag crops share `species`).
export function counts(itemId: string, storageId: StorageId, itemType?: string): Counts {
  const inventory = readSync('inventory');
  const stored = readSync(STORAGE_KEYS[storageId]);
  return {
    bag: quantityOf(isRecord(inventory) ? inventory.items : undefined, itemId, itemType),
    storage: stored === null ? null : quantityOf(stored, itemId, itemType),
  };
}

async function move(direction: 'take' | 'put', itemId: string, storageId: StorageId, quantity?: number) {
  if (!(storageId in STORAGE_KEYS)) return { error: `storageId must be one of ${Object.keys(STORAGE_KEYS).join(', ')}` };
  if (quantity !== undefined && !(Number.isInteger(quantity) && quantity >= 1)) return { error: 'quantity must be an integer >= 1' };
  const before = counts(itemId, storageId);
  const type = direction === 'take' ? 'RetrieveItemFromStorage' : 'PutItemInStorage';
  const payload = quantity === undefined ? { itemId, storageId } : { itemId, storageId, quantity };
  const sent = sendRoomAction(type, payload, { skipThrottle: true });
  if (!sent.ok) return { sent: sent.reason ?? 'refused', before };
  let reply = 'none (legacy transport, no server answer)';
  if (sent.awaitResult) {
    try {
      const r = await sent.awaitResult();
      reply = r.ok ? 'ok' : String(r.code ?? 'rejected');
    } catch {
      reply = 'timeout (outcome unknown)';
    }
  }
  await new Promise<void>((resolve) => { setTimeout(resolve, SETTLE_MS); });
  return { sent: 'ok', reply, before, after: counts(itemId, storageId) };
}

/** QPM_DEBUG_API.storageMove: the INP-5.1 / GRD-2.1 hand tests, one move per call (MoveItem on the wire). */
export const storageMoveDebugApi = {
  storageMove: {
    /** Storage → bag: `quantity` items, or the whole stack when omitted. itemId = seed species, toolId or decorId (charged crystal: its instance id). */
    take: (itemId: string, storageId: StorageId, quantity?: number) => move('take', itemId, storageId, quantity),
    /** Bag → storage: `quantity` items, or the whole stack when omitted. */
    put: (itemId: string, storageId: StorageId, quantity?: number) => move('put', itemId, storageId, quantity),
  },
};
