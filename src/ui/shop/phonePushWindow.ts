// Phone push window (ALR-8.3): sync button, the game's night-stage topics, and what the last sync did.

import { getPlayerIdSync } from '../../core/playerContext';
import { loadPushRules } from '../../catalogs/logic/pushRulesCatalog';
import { getItemCatalogName, getShopFacingCatalogEntry } from '../../catalogs/shopEligibility';
import type { ShopCatalogKind } from '../../catalogs/shopEligibility';
import { NIGHT_SUBJECT, WEATHER_SUBJECT, nightStageIds } from '../../features/shop/phonePushPlan';
import type { PushSkipReason, PushSkipped, PushTopic } from '../../features/shop/phonePushPlan';
import { getLastSync, getNightStages, onPhonePushChange, setNightStage } from '../../features/shop/phonePushPrefs';
import { t } from '../../i18n';
import { getAnySpriteDataUrl, isSpritesReady, onSpritesReady } from '../../sprite-v2/compat';
import { formatDate } from '../../utils/formatters';
import { getWeatherDefSafe } from '../../utils/game/catalogHelpers';
import { canonicalItemId } from '../../utils/restock/dataService';
import { createButton, createSpinner, createToggle } from '../components';
import { closeWindow, destroyWindow, isWindowOpen, openWindow } from '../core/modalWindow';
import { mountAlertSettings, type AlertLook } from '../alertCentre/settingsShell';
import { createIconBox } from './restockAlerts/cardShell';
import { getAlertSpriteUrl } from './restockAlerts/itemLook';
import { getPhonePushPhase, onPhonePushPhase, phonePushErrorText, phonePushSummary, startPhonePushSync } from './phonePushFlow';
import type { PhonePushPhase } from './phonePushFlow';

export const PHONE_PUSH_WINDOW_ID = 'qpm-phone-push';
// The game's own push bell (beta NotificationToggle.ts:40); key already used by rowCard.ts:29.
const ICON = 'sprite/ui/NotifierBellOn';
const STYLE_ID = 'qpm-phone-push-style';
const SHOP_BY_KIND: Record<ShopCatalogKind, string> = { plant: 'seed', egg: 'egg', item: 'tool', decor: 'decor' };

const CSS = [
  '.qpm-phone-push__note{font-size:var(--qpm-font-caption);color:var(--qpm-text-muted);}',
  '.qpm-phone-push__line{font-size:var(--qpm-font-body);color:var(--qpm-text);}',
  '.qpm-phone-push__error{font-size:var(--qpm-font-body);color:var(--qpm-danger);}',
  '.qpm-phone-push__row{display:flex;flex-wrap:wrap;align-items:center;gap:12px;}',
  '.qpm-phone-push__group{display:flex;flex-direction:column;gap:4px;margin-top:4px;}',
  '.qpm-phone-push__chips{display:flex;flex-wrap:wrap;gap:6px 12px;}',
  '.qpm-phone-push__chip{display:inline-flex;align-items:center;gap:6px;font-size:var(--qpm-font-body);color:var(--qpm-text);}',
].join('');

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  document.head.appendChild(style);
}

function div(className: string, text?: string): HTMLDivElement {
  const node = document.createElement('div');
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function uiSprite(key: string | null): string | null {
  return key && isSpritesReady() ? getAnySpriteDataUrl(key) || null : null;
}

export const PHONE_PUSH_LOOK: AlertLook = {
  icon: () => uiSprite(ICON),
  summary: phonePushSummary,
  accent: 'var(--qpm-info)',
};

interface EntryLook { name: string; iconUrl: string | null }

const capitalise = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

function itemLook(shopType: string | null, itemId: string): EntryLook {
  const name = getItemCatalogName(itemId) ?? itemId;
  const kind = getShopFacingCatalogEntry(itemId)?.kind;
  const shop = shopType ?? (kind ? SHOP_BY_KIND[kind] : null);
  return { name, iconUrl: shop && isSpritesReady() ? getAlertSpriteUrl(shop, itemId, name) : null };
}

function weatherLook(id: string): EntryLook {
  const def = getWeatherDefSafe(id);
  return { name: def?.name ?? id, iconUrl: uiSprite(def?.spriteKey ?? null) };
}

function topicLook(topic: PushTopic): EntryLook {
  if (topic.subject === NIGHT_SUBJECT) return { name: capitalise(topic.itemId), iconUrl: null };
  if (topic.subject === WEATHER_SUBJECT) return weatherLook(topic.itemId);
  return itemLook(null, topic.itemId);
}

/** Pins are `shop:itemId`, `weather:<id>`, or `night:<stage>` for a night topic. */
function pinLook(pin: string): EntryLook {
  const sep = pin.indexOf(':');
  if (sep <= 0) return { name: pin, iconUrl: null };
  const shop = pin.slice(0, sep);
  const id = pin.slice(sep + 1);
  if (shop === 'night') return { name: capitalise(id), iconUrl: null };
  if (shop === 'weather') return weatherLook(id);
  return itemLook(shop, canonicalItemId(shop, id));
}

function reasonText(reason: PushSkipReason): string {
  if (reason === 'not-offered') return t('feature.phonePush.reason.notOffered');
  if (reason === 'rules-unreadable') return t('feature.phonePush.reason.rulesUnreadable');
  return t('feature.phonePush.reason.unknownItem');
}

function chip(look: EntryLook, suffix?: string): HTMLElement {
  const node = div('qpm-phone-push__chip');
  if (look.iconUrl) node.append(createIconBox(look.iconUrl, look.name, 'sm'));
  const label = document.createElement('span');
  label.textContent = suffix ? `${look.name} — ${suffix}` : look.name;
  node.append(label);
  return node;
}

function group(title: string, chips: HTMLElement[]): HTMLElement {
  const node = div('qpm-phone-push__group');
  const list = div('qpm-phone-push__chips');
  list.append(...chips);
  node.append(div('qpm-phone-push__note', title), list);
  return node;
}

function renderLastSync(body: HTMLElement): void {
  const card = body.parentElement;
  const playerId = getPlayerIdSync();
  const last = playerId ? getLastSync(playerId) : null;
  if (card) card.style.display = last ? '' : 'none';
  if (!last) { body.replaceChildren(); return; }
  const r = last.result;
  const parts: HTMLElement[] = [div('qpm-phone-push__line', t('feature.phonePush.lastLine', {
    time: formatDate(last.at), added: r.added.length, removed: r.removed.length, unchanged: r.unchanged,
  }))];
  if (!r.ok) parts.push(div('qpm-phone-push__error', phonePushErrorText(r)));
  if (r.added.length > 0) parts.push(group(t('feature.phonePush.groupAdded'), r.added.map((x) => chip(topicLook(x)))));
  if (r.removed.length > 0) parts.push(group(t('feature.phonePush.groupRemoved'), r.removed.map((x) => chip(topicLook(x)))));
  if (r.skipped.length > 0) {
    parts.push(group(t('feature.phonePush.groupNotSent'), r.skipped.map((s: PushSkipped) => chip(pinLook(s.pin), reasonText(s.reason)))));
  }
  if (r.added.length > 0 || r.removed.length > 0) parts.push(div('qpm-phone-push__note', t('feature.phonePush.reloadNote')));
  body.replaceChildren(...parts);
}

function mountNightStages(body: HTMLElement): () => void {
  const row = div('qpm-phone-push__row');
  row.append(div('qpm-phone-push__note', t('feature.phonePush.nightLoading')));
  body.append(row, div('qpm-phone-push__note', t('feature.phonePush.nightNote')));
  let alive = true;
  // A bundle chunk read, not a game-server request.
  void loadPushRules().then((rules) => {
    if (!alive) return;
    const ids = rules ? nightStageIds(rules) : null;
    if (!ids || ids.length === 0) {
      row.replaceChildren(div('qpm-phone-push__note', t('feature.phonePush.nightUnreadable')));
      return;
    }
    const chosen = new Set(getNightStages());
    row.replaceChildren(...ids.map((id) => createToggle({
      size: 'compact',
      label: capitalise(id),
      checked: chosen.has(id),
      onChange: (on) => { setNightStage(id, on); },
    }).root));
  });
  return () => { alive = false; };
}

function renderPhonePush(root: HTMLElement): () => void {
  ensureStyles();
  const shell = mountAlertSettings(root, t('feature.phonePush.title'), PHONE_PUSH_LOOK);
  const cleanups: Array<() => void> = [shell.destroy];

  const syncBody = shell.addSection(t('feature.phonePush.syncTitle'));
  const button = createButton(t('feature.phonePush.syncButton'), { variant: 'primary', onClick: () => { void startPhonePushSync(); } });
  const status = div('qpm-phone-push__status');
  syncBody.append(div('qpm-phone-push__note', t('feature.phonePush.syncIntro')), button, status);
  const paintPhase = (p: PhonePushPhase): void => {
    button.disabled = p !== 'idle';
    if (p === 'checking') status.replaceChildren(createSpinner(t('feature.phonePush.checking')));
    else if (p === 'syncing') status.replaceChildren(createSpinner(t('feature.phonePush.syncing')));
    else status.replaceChildren();
  };
  paintPhase(getPhonePushPhase());
  cleanups.push(onPhonePushPhase(paintPhase));

  cleanups.push(mountNightStages(shell.addSection(t('feature.phonePush.nightTitle'))));

  const lastBody = shell.addSection(t('feature.phonePush.lastTitle'));
  const paint = (): void => {
    shell.refresh();
    renderLastSync(lastBody);
  };
  paint();
  cleanups.push(onPhonePushChange(paint), onSpritesReady(paint));
  return () => { for (const fn of cleanups) fn(); };
}

export function openPhonePushWindow(): void {
  if (isWindowOpen(PHONE_PUSH_WINDOW_ID)) {
    closeWindow(PHONE_PUSH_WINDOW_ID);
    return;
  }
  destroyWindow(PHONE_PUSH_WINDOW_ID);
  openWindow(PHONE_PUSH_WINDOW_ID, t('feature.phonePush.title'), renderPhonePush, '420px', '60vh');
}
