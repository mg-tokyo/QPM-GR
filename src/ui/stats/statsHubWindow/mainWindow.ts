// src/ui/statsHubWindow/mainWindow.ts
// Stats Hub window shell — tab bar, tab switching, lifecycle cleanup.

import { toggleWindow, windowLog } from '../../core/modalWindow';
import { storage } from '../../../utils/storage';
import { t } from '../../../i18n';
import { createSearchInput } from '../../components';
import { STATS_HUB_ACTIVE_TAB_KEY } from './constants';
import { buildGardenTab } from './gardenTab';
import { buildEconomyTab } from './economyTab';
import type { StatsSearch } from './types';

export function openStatsHubWindow(): void {
  toggleWindow('stats-hub', `📊 ${t('feature.statsHub.title')}`, renderStatsHub, '920px', '85vh');
}

type TabId = 'garden' | 'economy';

export function renderStatsHub(root: HTMLElement): void {
  root.style.cssText = 'display:flex;flex-direction:column;flex:1;min-height:0;';

  const savedTab = storage.get<string>(STATS_HUB_ACTIVE_TAB_KEY, 'garden');
  let activeTab: TabId = savedTab === 'economy' ? 'economy' : 'garden';
  let gardenCleanup: (() => void) | null = null;
  let economyCleanup: (() => void) | null = null;

  // Tab bar
  const tabBar = document.createElement('div');
  tabBar.dataset.tour = 'stats-tab-bar';
  tabBar.style.cssText = [
    'display:flex',
    'gap:4px',
    'padding:10px 14px 0',
    'border-bottom:1px solid rgba(143,130,255,0.2)',
    'flex-shrink:0',
  ].join(';');

  function makeTab(label: string): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    btn.style.cssText = [
      'padding:7px 16px',
      'font-size:14px',
      'font-weight:600',
      'border:none',
      'border-bottom:3px solid transparent',
      'background:transparent',
      'cursor:pointer',
      'color:rgba(224,224,224,0.55)',
      'transition:color 0.12s,border-color 0.12s',
    ].join(';');
    return btn;
  }

  const gardenBtn = makeTab(`🌿 ${t('feature.statsHub.tabGarden')}`);
  const economyBtn = makeTab(`💰 ${t('feature.statsHub.tabEconomy')}`);
  // One box for both tabs; kept across tab switches, cleared when the window closes (DAT-5 D3).
  let query = '';
  const searchListeners = new Set<() => void>();
  const search: StatsSearch = {
    get: () => query,
    onChange(cb) { searchListeners.add(cb); return () => { searchListeners.delete(cb); }; },
  };
  const searchBox = createSearchInput({
    placeholder: t('feature.statsHub.searchPlaceholder'),
    debounceMs: 150,
    onInput: (value) => {
      const next = value.trim().toLowerCase();
      if (next === query) return;
      query = next;
      for (const cb of [...searchListeners]) cb();
    },
  });
  searchBox.root.style.cssText += 'width:220px;margin:0 0 6px auto;align-self:center;';
  searchBox.root.dataset.tour = 'stats-search';

  tabBar.append(gardenBtn, economyBtn, searchBox.root);
  root.appendChild(tabBar);

  const tabContent = document.createElement('div');
  tabContent.style.cssText = 'display:flex;flex-direction:column;flex:1;min-height:0;overflow:hidden;';
  root.appendChild(tabContent);

  const tabBtns: Record<TabId, HTMLButtonElement> = { garden: gardenBtn, economy: economyBtn };

  function setActiveTab(tab: TabId): void {
    activeTab = tab;
    storage.set(STATS_HUB_ACTIVE_TAB_KEY, tab);
    tabContent.innerHTML = '';
    gardenCleanup?.(); gardenCleanup = null;
    economyCleanup?.(); economyCleanup = null;

    for (const [id, btn] of Object.entries(tabBtns)) {
      btn.style.color = id === tab ? 'var(--qpm-accent-hover)' : 'rgba(224,224,224,0.55)';
      btn.style.borderBottomColor = id === tab ? 'var(--qpm-accent)' : 'transparent';
    }

    const panel = document.createElement('div');
    panel.style.cssText = 'display:flex;flex-direction:column;flex:1;min-height:0;';
    tabContent.appendChild(panel);

    try {
      if (tab === 'garden') {
        gardenCleanup = buildGardenTab(panel, search);
      } else {
        economyCleanup = buildEconomyTab(panel, search);
      }
    } catch (error) {
      windowLog.warn('QPM-UI-002', { what: 'statsHub:tab', tab }, error);
      const errDiv = document.createElement('div');
      errDiv.style.cssText = 'padding:20px;color:rgba(224,224,224,0.4);font-size:14px;';
      errDiv.textContent = t('feature.statsHub.tabLoadError');
      panel.appendChild(errDiv);
    }
  }

  gardenBtn.addEventListener('click', () => setActiveTab('garden'));
  economyBtn.addEventListener('click', () => setActiveTab('economy'));

  // Cleanup subscriptions when window is closed; re-render on restore
  const WINDOW_ID = 'stats-hub';
  let needsRebuild = false;
  const onWindowClosed = (e: Event) => {
    if ((e as CustomEvent).detail?.id !== WINDOW_ID) return;
    gardenCleanup?.(); gardenCleanup = null;
    economyCleanup?.(); economyCleanup = null;
    searchBox.clear();
    needsRebuild = true;
  };
  const onWindowRestored = (e: Event) => {
    if ((e as CustomEvent).detail?.id !== WINDOW_ID) return;
    if (needsRebuild) {
      needsRebuild = false;
      setActiveTab(activeTab);
    }
  };
  window.addEventListener('qpm:window-closed', onWindowClosed);
  window.addEventListener('qpm:window-restored', onWindowRestored);

  setActiveTab(activeTab);

  // Tour system — auto-fire on first open + inject help button
  import('../../tour').then(({ checkTour, injectReplayButton }) => {
    checkTour('stats-hub', root);
    injectReplayButton('stats-hub');
  });
}
