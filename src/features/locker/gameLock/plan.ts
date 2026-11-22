import type { WalkedSlot } from '../../garden/slotWalk';
import type { LockerConfig } from '../types';
import { isTileLocked, type TileLockContext } from '../tileLockCheck';
import { getCropSizePercent } from '../../../utils/game/plantScales';

/** One `SetGrowSlotLock` send: `slot` is the dirt tile index, `growSlotId` the game's slotId. */
export interface GameLockTarget {
  id: string;
  slot: number;
  growSlotId: number;
}

export interface GameLockPlanInput {
  /** Walked from a real garden snapshot; an empty list drops every owned id. */
  slots: readonly WalkedSlot[];
  config: LockerConfig;
  /** The game-lock switch; the Locker master switch is read from `config.enabled`. */
  active: boolean;
  owned: ReadonlySet<string>;
  released: ReadonlySet<string>;
  /** Slots with a send awaiting its answer or its garden update: left exactly as they are. */
  pending: ReadonlySet<string>;
}

export interface GameLockPlan {
  lock: GameLockTarget[];
  unlock: GameLockTarget[];
  owned: string[];
  released: string[];
  /** Owned slots seen unlocked without a QPM send (now in `released`). */
  handUnlocked: string[];
}

// startTime is part of the id so a replanted crop on the same tile and slot is never taken for QPM's.
export function slotLockId(slot: Pick<WalkedSlot, 'tileKey' | 'slotId' | 'startTime'>): string {
  return `${slot.tileKey}|${slot.slotId}|${slot.startTime}`;
}

function dirtTileIndex(tileKey: string): number | null {
  if (!tileKey.startsWith('g:')) return null;
  const index = Number(tileKey.slice(2));
  return Number.isInteger(index) && index >= 0 ? index : null;
}

function lockContext(slot: WalkedSlot): TileLockContext {
  // Same size read as the harvest guard (guard.ts:186-193).
  const sizePercent = Math.max(50, Math.min(100, Math.round(getCropSizePercent({ size: slot.size, species: slot.species }))));
  const ctx: Extract<TileLockContext, { kind: 'plant' }> = { kind: 'plant', species: slot.species, mutations: slot.mutations, sizePercent };
  if (slot.baseSpecies) ctx.baseSpecies = slot.baseSpecies;
  return ctx;
}

export function wantsGameLock(slot: WalkedSlot, config: LockerConfig): boolean {
  return isTileLocked(lockContext(slot), config);
}

export function planGameLocks(input: GameLockPlanInput): GameLockPlan {
  const plan: GameLockPlan = { lock: [], unlock: [], owned: [], released: [], handUnlocked: [] };
  for (const slot of input.slots) {
    const tile = dirtTileIndex(slot.tileKey);
    if (tile === null) continue;
    const id = slotLockId(slot);
    const owned = input.owned.has(id);
    const released = input.released.has(id);

    if (input.pending.has(id)) {
      if (owned) plan.owned.push(id);
      if (released) plan.released.push(id);
      continue;
    }

    const target: GameLockTarget = { id, slot: tile, growSlotId: slot.slotId };
    if (owned) {
      if (!slot.locked) {
        plan.handUnlocked.push(id);
        plan.released.push(id);
        continue;
      }
      plan.owned.push(id);
      if (!input.active || !wantsGameLock(slot, input.config)) plan.unlock.push(target);
      continue;
    }

    if (released) plan.released.push(id);
    if (!slot.locked && !released && input.active && wantsGameLock(slot, input.config)) plan.lock.push(target);
  }
  return plan;
}
