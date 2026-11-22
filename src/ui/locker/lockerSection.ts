// src/ui/locker/lockerSection.ts
// Locker section orchestrator — 3-tab layout (General / Overrides / Restrictions).

import { getGameLockCount, getLockerConfig, onGameLockCountChange, updateLockerConfig } from '../../features/locker/index';
import { createTabBar } from '../components/tabBar';
import { createToggle } from '../components/toggle';
import { getEligibleData } from './lockerPrimitives';
import { buildGeneralPanel, buildOverridesPanel, buildRestrictionsPanel } from './lockerTabPanels';
import { t } from '../../i18n';

// ── Tab definitions ─────────────────────────────────────────────────────────

type TabId = 'general' | 'overrides' | 'restrictions';

const TAB_IDS: TabId[] = ['general', 'overrides', 'restrictions'];

function getTabDefs(): { id: string; label: string }[] {
  return [
    { id: 'general',      label: t('feature.locker.tab.general') },
    { id: 'overrides',    label: t('feature.locker.tab.overrides') },
    { id: 'restrictions', label: t('feature.locker.tab.restrictions') },
  ];
}

function buildGameLockRow(enabled: boolean, onToggle: (checked: boolean) => void): { root: HTMLElement; count: HTMLElement } {
  const root = document.createElement('div');
  root.style.cssText = 'display:flex;flex-direction:column;gap:4px;padding:0 0 4px 12px';

  const row = document.createElement('div');
  row.style.cssText = 'display:flex;align-items:center;justify-content:space-between';
  const label = document.createElement('div');
  label.textContent = t('feature.locker.gameLockSync');
  label.style.cssText = 'font-size:12px;font-weight:600;color:var(--qpm-text)';
  row.append(label, createToggle({ checked: enabled, onChange: onToggle }).root);

  const hint = document.createElement('div');
  hint.textContent = t('feature.locker.gameLockSyncHint');
  hint.style.cssText = 'font-size:12px;color:var(--qpm-text-muted)';

  const count = document.createElement('div');
  count.style.cssText = `font-size:12px;color:var(--qpm-text);display:${enabled ? 'block' : 'none'}`;

  root.append(row, hint, count);
  return { root, count };
}

// ── Main export ─────────────────────────────────────────────────────────────

export function createLockerSection(): { element: HTMLElement; cleanup: () => void } {
  const container = document.createElement('div');
  container.style.cssText = 'display:flex;flex-direction:column;gap:10px';

  let countLine: HTMLElement | null = null;
  const paintCount = (n: number): void => {
    if (countLine) countLine.textContent = t('feature.locker.gameLockCount', { count: n });
  };
  const offCount = onGameLockCountChange(paintCount);

  function render(): void {
    container.innerHTML = '';
    const cfg = getLockerConfig();

    // ── Master toggle (always visible, outside tabs) ──
    const masterRow = document.createElement('div');
    masterRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:4px 0';
    const masterLabel = document.createElement('div');
    masterLabel.textContent = t('feature.locker.enableLocker');
    masterLabel.style.cssText = 'font-size:13px;font-weight:600;color:var(--qpm-text,#eef0ff)';

    const toggle = createToggle({
      checked: cfg.enabled,
      onChange: (checked) => {
        updateLockerConfig({ enabled: checked });
        render();
      },
    });

    masterRow.append(masterLabel, toggle.root);
    container.appendChild(masterRow);

    const gameLock = buildGameLockRow(cfg.gameLockSync, (checked) => {
      updateLockerConfig({ gameLockSync: checked });
      render();
    });
    countLine = gameLock.count;
    paintCount(getGameLockCount());
    container.appendChild(gameLock.root);

    // ── Tab bar ──
    let activeTab: TabId = 'general';
    const eligible = getEligibleData();

    const panels: Record<TabId, HTMLElement> = {
      general: buildGeneralPanel(cfg),
      overrides: buildOverridesPanel(cfg, eligible),
      restrictions: buildRestrictionsPanel(cfg, eligible),
    };

    for (const id of TAB_IDS) {
      panels[id].style.display = id === activeTab ? 'flex' : 'none';
    }

    const panelSlot = document.createElement('div');
    for (const id of TAB_IDS) panelSlot.appendChild(panels[id]);

    const tabBar = createTabBar(getTabDefs(), {
      defaultTab: 'general',
      onChange: (id) => {
        const tabId = id as TabId;
        if (tabId === activeTab) return;
        panels[activeTab].style.display = 'none';
        activeTab = tabId;
        panels[activeTab].style.display = 'flex';
      },
    });

    container.appendChild(tabBar.root);
    container.appendChild(panelSlot);
  }

  render();
  return {
    element: container,
    cleanup: () => { offCount(); countLine = null; },
  };
}
