// GRD-2.5 (D3): choose the stacks auto-store leaves in the bag; layout approved 2026-11-21.

import { subscribe } from '../../core/gameState';
import {
  addAutoStoreKeep, getAutoStoreSettings, keepCandidates, onAutoStoreSettingsChange, readLiveSnapshot,
  removeAutoStoreKeep, type KeepCandidate,
} from '../../features/autoStore';
import { storagePanelLook } from '../../features/input/keybinds';
import { t } from '../../i18n';
import { getAnySpriteDataUrl, onSpritesReady } from '../../sprite-v2/compat';
import { HYDRATION_EVENT } from '../../sprite-v2/service/constants';
import { mountAlertSettings, type AlertLook } from '../alertCentre/settingsShell';
import { createEmptyState, createSearchInput, createToggle } from '../components';
import { closeWindow, destroyWindow, isWindowOpen, openWindow } from '../core/modalWindow';
import { itemLook, NAME_CSS, NOTE_CSS, ROW_CSS, smallIcon } from './look';

export const KEEP_PICKER_WINDOW_ID = 'qpm-auto-store-keep';

interface KeepRow {
  key: string;
  name: string;
  root: HTMLElement;
  setChecked(on: boolean): void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, css: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.style.cssText = css;
  if (text !== undefined) node.textContent = text;
  return node;
}

function keepRow(candidate: KeepCandidate, kept: boolean): KeepRow {
  const look = itemLook(candidate.itemType, candidate.itemId);
  const root = el('div', ROW_CSS);
  root.dataset.qpmAutoStoreKeepRow = candidate.key;
  root.dataset.qpmKeepName = look.name;
  const toggle = createToggle({
    size: 'compact',
    checked: kept,
    onChange: (on) => { if (on) addAutoStoreKeep(candidate.key); else removeAutoStoreKeep(candidate.key); },
  });
  toggle.input.setAttribute('aria-label', t('feature.autoStore.keepItemAria', { name: look.name }));
  root.append(toggle.root, smallIcon(look.spriteKey, look.name), el('span', NAME_CSS, look.name));
  if (candidate.inBag) root.append(el('span', `${NOTE_CSS}flex:none;`, t('feature.autoStore.keepInBag')));
  return { key: candidate.key, name: look.name, root, setChecked: toggle.setChecked };
}

const storageSprite = (storageId: string): string | null =>
  getAnySpriteDataUrl(storagePanelLook(storageId)?.spriteKey) || null;

function renderKeepPicker(root: HTMLElement): () => void {
  const look: AlertLook = {
    icon: () => getAnySpriteDataUrl('sprite/ui/StorageButton') || null,
    summary: () => t('feature.autoStore.keepSummary', { count: getAutoStoreSettings().keep.length }),
    accent: 'var(--qpm-accent)',
  };
  const shell = mountAlertSettings(root, t('feature.autoStore.keepTitle'), look);
  root.append(el('div', NOTE_CSS, t('feature.autoStore.keepNote')));
  const search = createSearchInput({ placeholder: t('feature.autoStore.keepSearch'), onInput: () => { applyFilter(); } });
  search.input.setAttribute('aria-label', t('feature.autoStore.keepSearch'));
  root.append(search.root);
  const empty = el('div', '');

  const bodies = new Map<string, HTMLElement>();
  let rows: KeepRow[] = [];
  let builtSignature: string | null = null;

  function applyFilter(): void {
    const q = search.getValue().trim().toLowerCase();
    let shown = 0;
    for (const body of bodies.values()) {
      let shownHere = 0;
      for (const node of body.children) {
        if (!(node instanceof HTMLElement)) continue;
        const match = !q || (node.dataset.qpmKeepName ?? '').toLowerCase().includes(q);
        node.style.display = match ? 'flex' : 'none';
        if (match) shownHere += 1;
      }
      shown += shownHere;
      (body.parentElement ?? body).style.display = shownHere > 0 ? '' : 'none';
    }
    const message = rows.length === 0 ? t('feature.autoStore.keepNone') : shown === 0 ? t('feature.autoStore.keepNoMatch') : null;
    empty.replaceChildren(...(message ? [createEmptyState(message)] : []));
  }

  // Rows rebuild when a storage's stack list or a bag tag changes; switches follow the settings.
  function build(force: boolean): void {
    const snapshot = readLiveSnapshot();
    const groups = snapshot ? keepCandidates(snapshot) : new Map<string, KeepCandidate[]>();
    const signature = [...groups]
      .map(([id, list]) => `${id}=${list.map(c => `${c.key}${c.inBag ? '*' : ''}`).join(',')}`).join('|');
    if (!force && signature === builtSignature) return;
    builtSignature = signature;
    const kept = new Set(getAutoStoreSettings().keep);
    rows = [];
    for (const body of bodies.values()) body.replaceChildren();
    for (const [storageId, list] of groups) {
      let body = bodies.get(storageId);
      if (!body) {
        body = shell.addSection(storagePanelLook(storageId)?.name ?? storageId, { icon: () => storageSprite(storageId) });
        body.dataset.qpmAutoStoreKeepSection = storageId;
        bodies.set(storageId, body);
      }
      const built = list.map(c => keepRow(c, kept.has(c.key))).sort((a, b) => a.name.localeCompare(b.name));
      body.append(...built.map(r => r.root));
      rows.push(...built);
    }
    root.append(empty);
    shell.refresh();
    applyFilter();
  }

  function syncKept(): void {
    const kept = new Set(getAutoStoreSettings().keep);
    for (const row of rows) row.setChecked(kept.has(row.key));
    shell.refresh();
  }

  const repaint = (): void => { build(true); };
  const cleanups = [
    subscribe('inventory', () => { build(false); }),
    onAutoStoreSettingsChange(syncKept),
    onSpritesReady(repaint),
  ];
  window.addEventListener(HYDRATION_EVENT, repaint);
  build(true);

  return () => {
    for (const off of cleanups.splice(0)) off();
    window.removeEventListener(HYDRATION_EVENT, repaint);
    search.destroy();
    shell.destroy();
  };
}

export function openKeepPicker(): void {
  if (isWindowOpen(KEEP_PICKER_WINDOW_ID)) {
    closeWindow(KEEP_PICKER_WINDOW_ID);
    return;
  }
  // Close ran the content cleanup; re-showing the hidden window would keep dead listeners.
  destroyWindow(KEEP_PICKER_WINDOW_ID);
  openWindow(KEEP_PICKER_WINDOW_ID, t('feature.autoStore.keepTitle'), renderKeepPicker, '420px', '80vh');
}
