// DAT-4: chance per restock under Celestial tiles in the game's shop window and every multi-shop panel.
import { getShopPanelIds } from '../../catalogs/logic/gamePanelsCatalog';
import { readSync, subscribe } from '../../core/gameState';
import { getRestockDataSync, onRestockDataUpdated } from '../../utils/restock/dataService';
import { storage } from '../../utils/storage';
import { isRecord } from '../../utils/typeGuards';
import { findModalHost, getOpenShopViews, onShopPanelsChange } from '../multiShop';
import type { PixiNode } from '../multiStorage/gameHooks';
import { createShopRateLabels, type ShopRateLabels } from './labels';
import { rateTextFor } from './text';

// A shop opened this frame builds its tiles on a later draw; retry for this many frames, then wait for the next change.
const BUILD_FRAMES = 30;
export const SHOP_RATES_ENABLED_KEY = 'qpm.shopRates.enabled.v1';

interface OpenView { root: PixiNode; shopType: string }

const enabledListeners = new Set<(enabled: boolean) => void>();
let started = false;
let labels: ShopRateLabels | null = null;
let cleanups: Array<() => void> = [];
let frame: number | null = null;
let lastShown = 0;

function asOpenView(view: unknown): OpenView | null {
  if (!isRecord(view) || !isRecord(view.container) || !isRecord(view.shopConfig)) return null;
  const shopType = view.shopConfig.shopType;
  return typeof shopType === 'string' ? { root: view.container as unknown as PixiNode, shopType } : null;
}

/** The shop the player has open (the modal) plus each multi-shop panel; the real panel is the modal's view. */
function openShopViews(): OpenView[] {
  const views = new Map<unknown, OpenView>();
  const modal = readSync('activeModal');
  const host = findModalHost();
  if (typeof modal === 'string' && (getShopPanelIds() ?? []).includes(modal) && isRecord(host) && host.built instanceof Map) {
    const view: unknown = host.built.get(modal);
    const open = asOpenView(view);
    if (open) views.set(view, open);
  }
  for (const view of getOpenShopViews()) {
    const open = asOpenView(view);
    if (open && !views.has(view)) views.set(view, open);
  }
  return [...views.values()];
}

export function isShopRatesEnabled(): boolean {
  return storage.get<unknown>(SHOP_RATES_ENABLED_KEY, true) !== false;
}

export function setShopRatesEnabled(enabled: boolean): void {
  if (enabled === isShopRatesEnabled()) return;
  storage.set(SHOP_RATES_ENABLED_KEY, enabled);
  for (const cb of [...enabledListeners]) {
    try { cb(enabled); } catch { /* a broken listener must not block the others */ }
  }
}

export function onShopRatesEnabledChange(cb: (enabled: boolean) => void): () => void {
  enabledListeners.add(cb);
  return () => { enabledListeners.delete(cb); };
}

function syncOnce(): boolean {
  if (!labels) return true;
  const open = isShopRatesEnabled() ? openShopViews() : [];
  if (open.length === 0) {
    labels.dispose();
    lastShown = 0;
    return true;
  }
  const rows = getRestockDataSync();
  const { unbuilt, shown } = labels.sync(open.map(({ root, shopType }) => ({
    root, textFor: (itemId: string) => rateTextFor(shopType, itemId, rows),
  })));
  lastShown = shown;
  return unbuilt === 0;
}

function scheduleSync(): void {
  if (!started) return;
  if (frame !== null) cancelAnimationFrame(frame);
  let left = BUILD_FRAMES;
  const step = (): void => {
    frame = null;
    if (!started) return;
    if (syncOnce() || --left <= 0) return;
    frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
}

export function startShopRates(): void {
  if (started) return;
  started = true;
  labels = createShopRateLabels();
  cleanups.push(subscribe('activeModal', scheduleSync));
  cleanups.push(subscribe('shops', scheduleSync));
  cleanups.push(onRestockDataUpdated(scheduleSync));
  cleanups.push(onShopPanelsChange(scheduleSync));
  cleanups.push(onShopRatesEnabledChange((enabled) => {
    if (enabled) { scheduleSync(); return; }
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    syncOnce();
  }));
  scheduleSync();
}

export function stopShopRates(): void {
  if (!started) return;
  started = false;
  if (frame !== null) cancelAnimationFrame(frame);
  frame = null;
  for (const off of cleanups.splice(0)) {
    try { off(); } catch { /* already gone */ }
  }
  labels?.dispose();
  labels = null;
}

export function describeShopRates(): Record<string, unknown> {
  return { started, enabled: isShopRatesEnabled(), shown: lastShown, open: openShopViews().map(v => v.shopType), lines: labels?.describe() ?? [] };
}
