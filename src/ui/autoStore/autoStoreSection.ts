import { subscribe } from '../../core/gameState';
import {
  getAutoStoreLastAction, getAutoStoreSettings, isStorageSwitchOn, onAutoStoreLastActionChange, onAutoStoreSettingsChange,
  parseKeepEntry, readLiveSnapshot, removeAutoStoreKeep, setAutoStoreEnabled, setAutoStoreStorage, type AutoStoreLastAction,
} from '../../features/autoStore';
import { storagePanelLook } from '../../features/input/keybinds';
import { t } from '../../i18n';
import { getAnySpriteDataUrl, onSpritesReady } from '../../sprite-v2/compat';
import { mountAlertSettings, type AlertLook } from '../alertCentre/settingsShell';
import { createButton, createToggle } from '../components';
import { openKeepPicker } from './keepPicker';
import { itemLook, NAME_CSS, NOTE_CSS, ROW_CSS, smallIcon, storageName } from './look';

/** Storages auto-store could top up: those holding at least one stack, in the inventory's order. */
function topUpStorages(): string[] {
  const snapshot = readLiveSnapshot();
  if (!snapshot) return [];
  return [...snapshot.storages].filter(([, counts]) => counts.size > 0).map(([id]) => id);
}

function lastText(action: AutoStoreLastAction | null): string {
  if (!action) return t('feature.autoStore.lastNone');
  const item = itemLook(action.itemType, action.itemId).name;
  const storage = storageName(action.storageId);
  return action.kind === 'stored'
    ? t('feature.autoStore.last', { count: action.count, item, storage })
    : t('feature.autoStore.lastFull', { item, storage });
}

function keepRow(entry: string): HTMLElement {
  const ref = parseKeepEntry(entry);
  const look = ref ? itemLook(ref.itemType, ref.itemId) : { name: entry, spriteKey: null };
  const row = document.createElement('div');
  row.style.cssText = ROW_CSS;
  row.dataset.qpmAutoStoreKeep = entry;
  const label = document.createElement('div');
  label.style.cssText = NAME_CSS;
  label.textContent = look.name;
  const remove = createButton('×', { variant: 'ghost', size: 'sm', onClick: () => { removeAutoStoreKeep(entry); } });
  remove.setAttribute('aria-label', t('feature.autoStore.keepRemoveAria', { name: look.name }));
  row.append(smallIcon(look.spriteKey, look.name), label, remove);
  return row;
}

/** The Auto-store card body (GRD-2 D4): master switch, last action, one switch per storage, keep-in-bag list. */
export function createAutoStoreSection(): { element: HTMLElement; cleanup: () => void } {
  const element = document.createElement('div');
  let storages = topUpStorages();

  const look: AlertLook = {
    icon: () => {
      const first = storages[0];
      return first ? getAnySpriteDataUrl(storagePanelLook(first)?.spriteKey) || null : null;
    },
    summary: () => {
      const settings = getAutoStoreSettings();
      if (!settings.enabled) return t('common.off');
      const on = storages.filter(id => isStorageSwitchOn(settings, id)).length;
      return t('feature.autoStore.summaryOn', { count: on });
    },
    accent: () => (getAutoStoreSettings().enabled ? 'var(--qpm-accent)' : 'var(--qpm-text-muted)'),
  };
  const shell = mountAlertSettings(element, t('feature.autoStore.title'), look);

  // Title-less card: the switch row below already names it (approved preview).
  const main = shell.addSection('');
  main.previousElementSibling?.remove();
  const masterRow = document.createElement('div');
  masterRow.style.cssText = ROW_CSS;
  const masterName = document.createElement('div');
  masterName.style.cssText = NAME_CSS;
  masterName.textContent = t('feature.autoStore.enable');
  const master = createToggle({ checked: getAutoStoreSettings().enabled, onChange: on => setAutoStoreEnabled(on) });
  master.input.setAttribute('aria-label', t('feature.autoStore.enable'));
  masterRow.append(masterName, master.root);
  const hint = document.createElement('div');
  hint.style.cssText = NOTE_CSS;
  hint.textContent = t('feature.autoStore.hint');
  const lastRow = document.createElement('div');
  lastRow.style.cssText = `${ROW_CSS}font-size:12px;color:var(--qpm-text);`;
  lastRow.dataset.qpmAutoStoreLast = '';
  main.append(masterRow, hint, lastRow);

  const list = shell.addSection(t('feature.autoStore.storagesTitle'));

  const keepBody = shell.addSection(t('feature.autoStore.keepTitle'));
  const keepList = document.createElement('div');
  keepList.style.cssText = 'display:flex;flex-direction:column;';
  const addKeep = createButton(t('feature.autoStore.keepAdd'), { variant: 'secondary', size: 'sm', onClick: openKeepPicker });
  addKeep.dataset.qpmAutoStoreKeepAdd = '';
  addKeep.style.alignSelf = 'flex-start';
  keepBody.append(keepList, addKeep);

  const paintLast = (): void => {
    const action = getAutoStoreLastAction();
    const text = document.createElement('span');
    text.textContent = lastText(action);
    if (!action) {
      text.style.color = 'var(--qpm-text-muted)';
      lastRow.replaceChildren(text);
      return;
    }
    const item = itemLook(action.itemType, action.itemId);
    lastRow.replaceChildren(smallIcon(item.spriteKey, item.name), text);
  };

  const paintStorages = (): void => {
    const settings = getAutoStoreSettings();
    if (storages.length === 0) {
      const empty = document.createElement('div');
      empty.style.cssText = NOTE_CSS;
      empty.textContent = t('feature.autoStore.noStorages');
      list.replaceChildren(empty);
      return;
    }
    list.replaceChildren(...storages.map((storageId) => {
      const panel = storagePanelLook(storageId);
      const name = panel?.name ?? storageId;
      const row = document.createElement('div');
      row.style.cssText = `${ROW_CSS}opacity:${settings.enabled ? '1' : '0.55'};`;
      row.dataset.qpmAutoStoreStorage = storageId;
      const label = document.createElement('div');
      label.style.cssText = NAME_CSS;
      label.textContent = name;
      const toggle = createToggle({
        checked: isStorageSwitchOn(settings, storageId),
        onChange: on => setAutoStoreStorage(storageId, on),
      });
      toggle.input.setAttribute('aria-label', name);
      row.append(smallIcon(panel?.spriteKey ?? null, name), label, toggle.root);
      return row;
    }));
  };

  const paintKeep = (): void => {
    const keep = getAutoStoreSettings().keep;
    if (keep.length === 0) {
      const empty = document.createElement('div');
      empty.style.cssText = NOTE_CSS;
      empty.textContent = t('feature.autoStore.keepEmpty');
      keepList.replaceChildren(empty);
      return;
    }
    keepList.replaceChildren(...keep.map(keepRow));
  };

  const paintAll = (): void => {
    master.setChecked(getAutoStoreSettings().enabled);
    paintLast();
    paintStorages();
    paintKeep();
    shell.refresh();
  };

  const cleanups = [
    onAutoStoreSettingsChange(paintAll),
    onAutoStoreLastActionChange(paintLast),
    onSpritesReady(paintAll),
    subscribe('inventory', () => {
      const next = topUpStorages();
      if (next.join('|') === storages.join('|')) return;
      storages = next;
      paintStorages();
      shell.refresh();
    }),
  ];
  paintAll();

  return {
    element,
    cleanup: () => {
      for (const off of cleanups.splice(0)) off();
      shell.destroy();
    },
  };
}
