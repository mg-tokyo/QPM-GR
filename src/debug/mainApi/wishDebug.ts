import { getFavoritedItemIds } from '../../store/inventory';
import { sendRoomAction } from '../../websocket/api';
import { counts as storageCounts } from './storageMoveDebug';

// The state patch lands just after the command result; one short wait lets `after` show it.
const SETTLE_MS = 500;

function counts(species: string) {
  const { bag, storage } = storageCounts(species, 'SeedSilo', 'Seed');
  return { bag, silo: storage, favourited: getFavoritedItemIds().has(species) };
}

// Spends a real seed: maintainer-run only (the fixture refuses Wish, src/debug/fixture/rules.ts).
async function send(species: string) {
  const before = counts(species);
  const sent = sendRoomAction('Wish', { itemId: species }, { skipThrottle: true });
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
  return { sent: 'ok', reply, before, after: counts(species) };
}

/** QPM_DEBUG_API.wish: the GRD-9.1 one-seed live test. */
export const wishDebugApi = {
  wish: { counts, send },
};
