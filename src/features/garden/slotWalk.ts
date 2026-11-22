import type { GardenSnapshot } from './bridge';
import { isRecord } from '../../utils/typeGuards';

export interface WalkedSlot {
  /** `g:<dirtTileIdx>` or `b:<boardwalkTileIdx>`, the keys `setStatsHubTileOverride` takes. */
  tileKey: string;
  /** The game's `slotId`; the array position only when the slot has none (array order ≠ slotId). */
  slotId: number;
  startTime: number;
  species: string;
  /** The tile's plant; differs from `species` on rare-variant slots. */
  baseSpecies: string | null;
  mutations: string[];
  size: number | null;
  /** The game's grow-slot padlock; the field is absent or false when unlocked. */
  locked: boolean;
}

const TILE_MAPS = [['tileObjects', 'g'], ['boardwalkTileObjects', 'b']] as const;

export function walkPlantSlots(snapshot: GardenSnapshot): WalkedSlot[] {
  if (!snapshot) return [];
  const out: WalkedSlot[] = [];
  for (const [field, prefix] of TILE_MAPS) {
    const tiles = snapshot[field];
    if (!isRecord(tiles)) continue;
    for (const [key, tile] of Object.entries(tiles)) {
      if (!isRecord(tile) || tile.objectType !== 'plant' || !Array.isArray(tile.slots)) continue;
      const baseSpecies = typeof tile.species === 'string' && tile.species.length > 0 ? tile.species : null;
      tile.slots.forEach((slot: unknown, position: number) => {
        if (!isRecord(slot) || typeof slot.species !== 'string' || typeof slot.startTime !== 'number') return;
        out.push({
          tileKey: `${prefix}:${key}`,
          slotId: typeof slot.slotId === 'number' ? slot.slotId : position,
          startTime: slot.startTime,
          species: slot.species,
          baseSpecies,
          mutations: Array.isArray(slot.mutations)
            ? slot.mutations.filter((m: unknown): m is string => typeof m === 'string')
            : [],
          size: typeof slot.size === 'number' ? slot.size : null,
          locked: slot.locked === true,
        });
      });
    }
  }
  return out;
}
