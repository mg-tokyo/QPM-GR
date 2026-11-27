import { createSearchInput, createSelect, type SelectOption } from '../components';
import { resolveVariantKey } from '../../features/journal/unlogged';
import { getPetSafe, getPlantSafe } from '../../utils/game/catalogHelpers';
import { t } from '../../i18n';
import type { VariantInfo } from './speciesCard';

export interface JournalFilterState {
  query: string;
  /** '' = any; otherwise keep only species missing this variant. */
  variant: string;
}

interface Entry { species: string; variants: VariantInfo[] }

export function journalSpeciesName(kind: 'produce' | 'pets', species: string): string {
  if (kind === 'pets') return getPetSafe(species)?.name ?? species;
  const crop = getPlantSafe(species)?.crop as { name?: unknown } | undefined;
  return typeof crop?.name === 'string' ? crop.name : species;
}

/** Search matches the species id or its game name (case-insensitive); the variant filter keeps species missing it. */
export function filterJournalEntries<E extends Entry>(
  entries: readonly E[], filters: JournalFilterState, kind: 'produce' | 'pets', nameOf = journalSpeciesName,
): E[] {
  const query = filters.query.trim().toLowerCase();
  const wanted = filters.variant ? resolveVariantKey(filters.variant) : '';
  return entries.filter((entry) => {
    if (query && !entry.species.toLowerCase().includes(query) && !nameOf(kind, entry.species).toLowerCase().includes(query)) return false;
    return !wanted || entry.variants.some((v) => !v.collected && resolveVariantKey(v.variant) === wanted);
  });
}

export interface JournalFilterRow {
  root: HTMLElement;
  getState(): JournalFilterState;
  /** Variants of the active tab in journal order; resets the choice when it is not among them. */
  setVariants(variants: readonly string[]): void;
  /** Search and variant filter apply to the Produce and Pets tabs only. */
  setFiltersVisible(visible: boolean): void;
  destroy(): void;
}

/** The Missing-toggle row with search and "Missing variant"; not saved across opens. */
export function createJournalFilterRow(missingToggle: HTMLElement, onChange: () => void): JournalFilterRow {
  const state: JournalFilterState = { query: '', variant: '' };
  const root = document.createElement('div');
  root.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;';

  const search = createSearchInput({
    placeholder: t('feature.journal.searchPlaceholder'),
    onInput: (value) => { state.query = value; onChange(); },
  });
  search.root.style.cssText += 'flex:1;min-width:120px;width:auto;';

  const selectHost = document.createElement('div');
  let variantKey = '';
  const renderSelect = (variants: readonly string[]): void => {
    const options: SelectOption[] = [
      { value: '', label: t('feature.journal.missingVariantAny') },
      ...variants.map((v) => ({ value: v, label: t('feature.journal.missingVariantOption', { variant: v }) })),
    ];
    selectHost.replaceChildren(createSelect(options, state.variant, (value) => { state.variant = value; onChange(); }));
  };
  renderSelect([]);

  missingToggle.style.marginBottom = '0';
  root.append(missingToggle, search.root, selectHost);

  return {
    root,
    getState: () => ({ ...state }),
    setVariants(variants) {
      const key = variants.join('\u0000');
      if (key === variantKey) return;
      variantKey = key;
      if (state.variant && !variants.includes(state.variant)) state.variant = '';
      renderSelect(variants);
    },
    setFiltersVisible(visible) {
      search.root.style.display = visible ? '' : 'none';
      selectHost.style.display = visible ? '' : 'none';
    },
    destroy: () => search.destroy(),
  };
}
