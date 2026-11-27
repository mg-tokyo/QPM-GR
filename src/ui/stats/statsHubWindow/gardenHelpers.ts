// Garden tab helpers: filter persistence, mutation pill names, garden value, species dropdown row.

import { storage } from '../../../utils/storage';
import { getMutationName, getMutationsSafe } from '../../../utils/game/catalogHelpers';
import { computeMutationMultiplier } from '../../../utils/game/cropMultipliers';
import { createToggle } from '../../components';
import type { TileEntry, StatsHubFilters } from './types';
import { STATS_HUB_FILTERS_KEY, FILTER_MUTATIONS_FALLBACK } from './constants';
import { plantSprite } from './spriteHelpers';
import { speciesBasePrice } from './tileHelpers';
import { mutsMatch, filterCompatibleMutations, simulateMutationsAfterApplying, isTileActionable } from './mutationCompat';

export function loadStatsHubFilters(): StatsHubFilters {
  return storage.get<StatsHubFilters>(STATS_HUB_FILTERS_KEY, {}) ?? {};
}

export function saveStatsHubFilters(patch: Partial<StatsHubFilters>): void {
  const current = loadStatsHubFilters();
  storage.set(STATS_HUB_FILTERS_KEY, { ...current, ...patch });
}

/**
 * Returns the list of mutation display names for the filter pills.
 * Prefers the runtime mutation catalog so new game mutations appear automatically.
 * Falls back to the hardcoded list when the catalog isn't ready.
 */
export function getFilterMutations(): string[] {
  const names = getMutationsSafe().map(getMutationName);
  return names.length > 0 ? names : [...FILTER_MUTATIONS_FALLBACK];
}

export function computeGardenValue(
  tiles: TileEntry[],
  selectedMutations: string[],
  maxSizeOnly = false,
): { current: number; potential: number } {
  let current = 0;
  let potential = 0;
  for (const tile of tiles) {
    const tileIsComplete = selectedMutations.length > 0 ? !isTileActionable(tile, selectedMutations) : true;

    for (const slot of tile.slots) {
      // Per-slot base price — rare-variant slots are priced as their own species
      const base = speciesBasePrice(slot.species);
      if (base <= 0) continue;
      const mutMult = computeMutationMultiplier(slot.mutations).totalMultiplier;
      const slotCurrent = Math.round(base * slot.targetScale * mutMult);
      current += slotCurrent;

      const potentialScale = (maxSizeOnly && slot.sizePercent < 100) ? slot.maxScale : slot.targetScale;

      let potentialMutMult = mutMult;
      if (selectedMutations.length > 0 && !tileIsComplete) {
        const slotMissing = selectedMutations.filter(
          (sel) => !slot.mutations.some((m) => mutsMatch(m, sel)),
        );
        const toAdd = filterCompatibleMutations(slot.mutations, slotMissing);
        const withSelected = simulateMutationsAfterApplying(slot.mutations, toAdd);
        potentialMutMult = computeMutationMultiplier(withSelected).totalMultiplier;
      }

      potential += Math.round(base * potentialScale * potentialMutMult);
    }
  }
  return { current, potential };
}

export function buildSpeciesCheckRow(
  label: string,
  checked: boolean,
  onChange: (checked: boolean) => void,
  species?: string,
): HTMLElement {
  const row = document.createElement('label');
  row.style.cssText = 'display:flex;align-items:center;gap:8px;padding:4px 6px;border-radius:6px;cursor:pointer;font-size:12px;color:var(--qpm-text);';
  // eslint-disable-next-line qpm/no-hardcoded-colors -- moved unchanged from gardenTab.ts (pure split); no token at 0.1
  row.addEventListener('mouseenter', () => { row.style.background = 'rgba(143,130,255,0.1)'; });
  row.addEventListener('mouseleave', () => { row.style.background = ''; });

  const toggle = createToggle({ checked, onChange, size: 'compact' });
  row.appendChild(toggle.root);

  if (species) {
    const spriteWrap = plantSprite(species, [], 20, false);
    spriteWrap.style.flexShrink = '0';
    row.appendChild(spriteWrap);
  }

  const txt = document.createElement('span');
  txt.textContent = label;
  row.appendChild(txt);
  return row;
}
