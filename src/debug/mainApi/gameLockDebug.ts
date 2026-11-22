import { forceRefreshGarden, getGardenSnapshot } from '../../features/garden/bridge';
import { walkPlantSlots } from '../../features/garden/slotWalk';
import {
  getGameLockReleased, getGameLockStatus, getLockerConfig, loadGameLockOwned, planGameLocks, slotLockId,
  updateLockerConfig, wantsGameLock,
} from '../../features/locker';
import { getPlayerIdSync } from '../../core/playerContext';
import { isRecord } from '../../utils/typeGuards';
import { newClientItemId, sendRoomAction, type RoomActionType } from '../../websocket/api';

type SlotState = { species: unknown; locked: unknown; hasLockedField: boolean } | null;

// The state patch lands just after the command result; one short wait lets `after` show it.
const SETTLE_MS = 500;

function readSlot(dirtTileIndex: number, growSlotId: number): SlotState {
  forceRefreshGarden();
  const tile = getGardenSnapshot()?.tileObjects?.[String(dirtTileIndex)];
  if (!isRecord(tile) || !Array.isArray(tile.slots)) return null;
  const slot: unknown = tile.slots.find((s: unknown) => isRecord(s) && s.slotId === growSlotId);
  if (!isRecord(slot)) return null;
  return { species: slot.species, locked: slot.locked, hasLockedField: 'locked' in slot };
}

async function sendAndRead(type: RoomActionType, payload: Record<string, unknown>, tile: number, growSlotId: number) {
  const before = readSlot(tile, growSlotId);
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
  return { sent: 'ok', reply, before, after: readSlot(tile, growSlotId) };
}

// Read-only: the planner on the live garden as if the game-lock switch were on. Sends nothing.
function planLive() {
  forceRefreshGarden();
  const slots = walkPlantSlots(getGardenSnapshot());
  const config = getLockerConfig();
  const playerId = getPlayerIdSync();
  const owned = playerId ? loadGameLockOwned(playerId) : new Set<string>();
  const released = playerId ? getGameLockReleased(playerId) : new Set<string>();
  const plan = planGameLocks({ slots, config, active: true, owned, released, pending: new Set() });
  const dirt = slots.filter((s) => s.tileKey.startsWith('g:'));
  return {
    playerId,
    lockerOn: config.enabled,
    dirtSlots: dirt.length,
    lockerBlocks: dirt.filter((s) => wantsGameLock(s, config)).length,
    padlockedNow: dirt.filter((s) => s.locked).map(slotLockId),
    ...plan,
  };
}

function verdict(dirtTileIndex: number, growSlotId: number) {
  const slot = walkPlantSlots(getGardenSnapshot())
    .find((s) => s.tileKey === `g:${dirtTileIndex}` && s.slotId === growSlotId);
  if (!slot) return null;
  return { id: slotLockId(slot), species: slot.species, mutations: slot.mutations, size: slot.size, locked: slot.locked, lockerBlocks: wantsGameLock(slot, getLockerConfig()) };
}

/** QPM_DEBUG_API.gameLock: the GRD-1.1 live check. Own garden dirt tiles only (`tileObjects` index). */
export const gameLockDebugApi = {
  gameLock: {
    read: (dirtTileIndex: number, growSlotId: number) => readSlot(dirtTileIndex, growSlotId),
    plan: planLive,
    verdict,
    /** The runner (GRD-1.3): switch, owned count, pending/refused slots, last pass. */
    status: getGameLockStatus,
    /** Flips the hidden `gameLockSync` Locker setting (the UI switch lands in GRD-1.4). */
    setSync: (on: boolean) => updateLockerConfig({ gameLockSync: on }).gameLockSync,
    set: (dirtTileIndex: number, growSlotId: number, locked: boolean) =>
      sendAndRead('SetGrowSlotLock', { slot: dirtTileIndex, growSlotId, locked }, dirtTileIndex, growSlotId),
    /** Server's answer to a harvest of this slot (expected 'cropLocked' while locked). */
    tryHarvest: (dirtTileIndex: number, growSlotId: number) =>
      sendAndRead('HarvestCrop', { slot: dirtTileIndex, slotsIndex: growSlotId, cropItemId: newClientItemId() }, dirtTileIndex, growSlotId),
  },
};
