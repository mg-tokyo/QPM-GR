// GRD-9.3: the species list of the Seed disposal window (one row per owned, non-favourited seed).

import type { SeedRow } from '../../features/seedDisposal';
import { formatNumber, t } from '../../i18n';
import { createEmptyState, createNumberInput } from '../components';
import { itemLook, NAME_CSS, NOTE_CSS, ROW_CSS, smallIcon, storageName } from '../autoStore/look';

interface RowView {
  root: HTMLElement;
  name: string;
  owned: number;
  counts: HTMLElement;
  input: HTMLInputElement;
}

export interface SeedRowList {
  readonly element: HTMLElement;
  /** Rebuilds when the species set changes; otherwise only counts and caps repaint, so typing is never lost. */
  update(rows: readonly SeedRow[]): void;
  filter(query: string): void;
  /** species → amount, clamped to what is owned; zero rows left out. */
  want(): Record<string, number>;
  total(): number;
  setLocked(locked: boolean): void;
  clearAmounts(): void;
}

function countsText(row: SeedRow): string {
  const bag = formatNumber(row.bag);
  if (row.stored > 0 && row.storageId) {
    return t('feature.seedDisposal.counts', { bag, storage: storageName(row.storageId), stored: formatNumber(row.stored) });
  }
  return t('feature.seedDisposal.countsBag', { bag });
}

const clampAmount = (raw: string, owned: number): number => {
  const value = Math.floor(Number(raw));
  return Number.isFinite(value) ? Math.min(owned, Math.max(0, value)) : 0;
};

export function createSeedRowList(onAmountChange: () => void): SeedRowList {
  const element = document.createElement('div');
  element.style.cssText = 'display:flex;flex-direction:column;';
  const list = document.createElement('div');
  list.style.cssText = 'display:flex;flex-direction:column;';
  const empty = document.createElement('div');
  element.append(list, empty);

  let views = new Map<string, RowView>();
  let query = '';
  let locked = false;

  function buildRow(row: SeedRow): RowView {
    const look = itemLook('Seed', row.species);
    const root = document.createElement('div');
    root.style.cssText = ROW_CSS;
    root.dataset.qpmSeedDisposalRow = row.species;
    const name = document.createElement('div');
    name.style.cssText = NAME_CSS;
    name.textContent = look.name;
    const counts = document.createElement('span');
    counts.style.cssText = `${NOTE_CSS}flex:none;`;
    const owned = row.bag + row.stored;
    const amount = createNumberInput({ min: 0, max: owned, value: 0 });
    amount.input.setAttribute('aria-label', t('feature.seedDisposal.amountAria', { name: look.name }));
    const view: RowView = { root, name: look.name, owned, counts, input: amount.input };
    amount.input.addEventListener('input', onAmountChange);
    amount.input.addEventListener('change', () => {
      amount.setValue(clampAmount(amount.input.value, view.owned));
      onAmountChange();
    });
    root.append(smallIcon(look.spriteKey, look.name), name, counts, amount.root);
    return view;
  }

  function paintCounts(view: RowView, row: SeedRow): void {
    view.owned = row.bag + row.stored;
    view.input.max = String(view.owned);
    view.counts.textContent = countsText(row);
  }

  function applyFilter(): void {
    const q = query.trim().toLowerCase();
    let shown = 0;
    for (const view of views.values()) {
      const match = !q || view.name.toLowerCase().includes(q);
      view.root.style.display = match ? 'flex' : 'none';
      if (match) shown += 1;
    }
    const message = views.size === 0
      ? t('feature.seedDisposal.none')
      : shown === 0 ? t('feature.seedDisposal.noMatch') : null;
    empty.replaceChildren(...(message ? [createEmptyState(message)] : []));
  }

  function update(rows: readonly SeedRow[]): void {
    const sameSet = rows.length === views.size && rows.every(r => views.has(r.species));
    if (!sameSet) {
      const kept = new Map<string, string>([...views].map(([species, v]) => [species, v.input.value]));
      const next = new Map<string, RowView>();
      for (const row of rows) {
        const view = buildRow(row);
        const previous = kept.get(row.species);
        if (previous !== undefined) view.input.value = previous;
        view.input.disabled = locked;
        next.set(row.species, view);
      }
      views = next;
      list.replaceChildren(...[...views.values()].sort((a, b) => a.name.localeCompare(b.name)).map(v => v.root));
    }
    for (const row of rows) {
      const view = views.get(row.species);
      if (view) paintCounts(view, row);
    }
    applyFilter();
  }

  function want(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [species, view] of views) {
      const amount = clampAmount(view.input.value, view.owned);
      if (amount > 0) out[species] = amount;
    }
    return out;
  }

  return {
    element,
    update,
    filter: (next) => { query = next; applyFilter(); },
    want,
    total: () => Object.values(want()).reduce((sum, n) => sum + n, 0),
    setLocked: (next) => {
      locked = next;
      for (const view of views.values()) view.input.disabled = next;
    },
    clearAmounts: () => { for (const view of views.values()) view.input.value = '0'; },
  };
}
