// src/ui/statsHubWindow/economyTab.ts
// Economy tab — balances, spending, transactions, compare with room player.

import { onGardenSnapshot, getGardenSnapshot } from '../../../features/garden/bridge';
import { t } from '../../../i18n';
import { formatCoinsAbbreviated } from '../../../features/economy/valueCalculator';
import { computeGardenValueFromCatalog } from '../../../features/economy/valueCalculator';
import { computeInventoryValue, computeAllStoragesValue, computeActivePetsValue, computePlacedDecorAndEggValue, computeGrowingCropsValue, onStorageDataChange } from '../../../features/economy/storageValue';
import { onInventoryChange, getInventoryItems } from '../../../store/inventory';
import { onActivePetInfos, getActivePetInfos } from '../../../store/pets';
import { debounceCancelable } from '../../../utils/scheduling/debounce';
import { getFriendBonusMultiplier, onFriendBonusChange } from '../../../store/friendBonus';
import { getTopGardenItems, getTopInventoryItems, getTopNetWorthItems } from '../../../features/economy/topValueItems';
import { getCachedStorages } from '../../../features/economy/storageValue';
import { subscribeEconomy, getEconomySnapshot, type EconomySnapshot } from '../../../store/economyTracker';
import type { ShopCategoryKey } from '../../../store/stats';
import {
  startRoomPlayerEconomy,
  getRoomPlayersSnapshot,
  onRoomPlayersChange,
  type RoomPlayersSnapshot,
} from '../../../features/economy/roomPlayerEconomy';
import {
  togglePlayerCompareCard,
  isPlayerCompareCardOpen,
  getCompareTargetPlayerId,
  setCompareTarget,
} from '../../economy/playerCompareFloatingCard';
import { pillBtnCss, appendSectionHeader } from './styleHelpers';
import { embedTopDropdown } from './economyTopValue';
import { balanceChip, updateBalanceChip, spendingRow, buildTransactionRow, buildCompareGrid, transactionLabel } from './economyRows';
import { createEmptyState } from '../../components';
import type { StatsSearch } from './types';

// ---------------------------------------------------------------------------
// Main economy tab builder
// ---------------------------------------------------------------------------

export function buildEconomyTab(container: HTMLElement, search?: StatsSearch): () => void {
  container.style.cssText = 'display:flex;flex-direction:column;flex:1;min-height:0;';

  const content = document.createElement('div');
  content.style.cssText = 'flex:1;overflow-y:auto;padding:12px 14px;display:flex;flex-direction:column;gap:14px;';
  container.appendChild(content);

  const chipsGrid = document.createElement('div');
  chipsGrid.dataset.tour = 'stats-balance-chips';
  chipsGrid.style.cssText = 'display:grid;grid-template-columns:repeat(3,1fr);gap:8px;';
  const coinsRefs = balanceChip(t('feature.statsHub.economy.coins'), 'coins');
  const creditsRefs = balanceChip(t('feature.statsHub.economy.credits'), 'credits');
  const dustRefs = balanceChip(t('feature.statsHub.economy.magicDust'), 'dust');
  const gardenRefs = balanceChip(t('feature.statsHub.economy.garden'), 'garden');
  const invRefs = balanceChip(t('feature.statsHub.economy.inventory'), 'inventory');
  const nwRefs = balanceChip(t('feature.statsHub.economy.netWorth'), 'netWorth');
  chipsGrid.append(coinsRefs.el, creditsRefs.el, dustRefs.el, gardenRefs.el, invRefs.el, nwRefs.el);
  content.appendChild(chipsGrid);

  const spendingSection = document.createElement('div');
  spendingSection.style.cssText = 'display:flex;flex-direction:column;gap:14px;';
  content.appendChild(spendingSection);

  const txSection = document.createElement('div');
  txSection.style.cssText = 'display:flex;flex-direction:column;gap:14px;';
  content.appendChild(txSection);

  const gardenDd = embedTopDropdown(gardenRefs.el);
  const invDd = embedTopDropdown(invRefs.el);
  const nwDd = embedTopDropdown(nwRefs.el);

  function refreshDropdowns(): void {
    const fb2 = getFriendBonusMultiplier();
    gardenDd.update(getTopGardenItems(getGardenSnapshot(), fb2));
    invDd.update(getTopInventoryItems(getInventoryItems(), fb2));
    nwDd.update(getTopNetWorthItems(
      getGardenSnapshot(), getInventoryItems(), getCachedStorages(), getActivePetInfos(), fb2,
    ));
  }
  refreshDropdowns();
  const debouncedDropdownRefresh = debounceCancelable(refreshDropdowns, 300);
  const unsubDdG = onGardenSnapshot(() => debouncedDropdownRefresh(), false);
  const unsubDdI = onInventoryChange(() => debouncedDropdownRefresh());
  const unsubDdP = onActivePetInfos(() => debouncedDropdownRefresh(), false);
  const unsubDdB = onFriendBonusChange(() => debouncedDropdownRefresh());
  const unsubDdS = onStorageDataChange(() => debouncedDropdownRefresh());

  function updateAssetValues(): void {
    const fb = getFriendBonusMultiplier();
    const snap = getGardenSnapshot();
    const gardenVal = computeGardenValueFromCatalog(snap, fb);
    const growingVal = computeGrowingCropsValue(snap);
    const invVal = computeInventoryValue(fb);
    const storageVal = computeAllStoragesValue(fb);
    const petsVal = computeActivePetsValue(fb);
    const placedDecorVal = computePlacedDecorAndEggValue(snap);
    updateBalanceChip(gardenRefs, formatCoinsAbbreviated(gardenVal), '#ffd600', null, true);
    updateBalanceChip(invRefs, formatCoinsAbbreviated(invVal), '#ffd600', null, true);
    const coins = getEconomySnapshot().coins.balance || 0;
    const nw = (gardenVal || 0) + (growingVal || 0) + (invVal || 0) + (storageVal || 0) + (petsVal || 0) + (placedDecorVal || 0);
    updateBalanceChip(nwRefs, formatCoinsAbbreviated(coins + nw), '#8f82ff', null, true);
  }
  updateAssetValues();

  const debouncedAssetUpdate = debounceCancelable(() => updateAssetValues(), 250);

  const unsubGarden = onGardenSnapshot(() => debouncedAssetUpdate(), false);
  const unsubInventory = onInventoryChange(() => debouncedAssetUpdate());
  const unsubPets = onActivePetInfos(() => debouncedAssetUpdate(), false);
  const unsubFriendBonus = onFriendBonusChange(() => debouncedAssetUpdate());
  const unsubStorage = onStorageDataChange(() => debouncedAssetUpdate());

  // --- Compare with Room Player section (outside content so it doesn't get wiped) ---
  const compareCleanups: Array<() => void> = [];
  const compareSection = document.createElement('div');
  compareSection.style.cssText = 'padding:8px 14px 12px;border-top:1px solid rgba(143,130,255,0.12);flex-shrink:0;';
  container.appendChild(compareSection);

  // Lazy-start roomPlayerEconomy
  let roomEconStarted = false;
  const compareSelectRef = { el: null as HTMLSelectElement | null };
  const compareGridRef = { el: null as HTMLElement | null };

  function updateCompareDropdown(snap: RoomPlayersSnapshot): void {
    const select = compareSelectRef.el;
    if (!select) return;

    const prevValue = select.value;
    select.innerHTML = '';

    if (snap.others.length === 0) {
      const opt = document.createElement('option');
      opt.textContent = t('feature.statsHub.economy.noOtherPlayers');
      opt.disabled = true;
      opt.selected = true;
      select.appendChild(opt);
      select.disabled = true;
      // Clear grid
      if (compareGridRef.el) compareGridRef.el.innerHTML = '';
      return;
    }

    select.disabled = false;

    // Placeholder
    const placeholder = document.createElement('option');
    placeholder.textContent = t('feature.statsHub.economy.selectPlayer');
    placeholder.value = '';
    placeholder.disabled = true;
    select.appendChild(placeholder);

    let foundPrev = false;
    for (const player of snap.others) {
      const opt = document.createElement('option');
      opt.value = player.playerId;
      opt.textContent = player.displayName;
      if (player.playerId === prevValue) {
        opt.selected = true;
        foundPrev = true;
      }
      select.appendChild(opt);
    }

    if (!foundPrev) {
      placeholder.selected = true;
      if (compareGridRef.el) compareGridRef.el.innerHTML = '';
      // If the previously selected player left, show notice
      if (prevValue) {
        if (compareGridRef.el) {
          const notice = document.createElement('div');
          notice.style.cssText = 'color:rgba(224,224,224,0.35);font-size:11px;padding:6px 0;text-align:center;';
          notice.textContent = t('feature.statsHub.economy.playerLeft');
          compareGridRef.el.innerHTML = '';
          compareGridRef.el.appendChild(notice);
        }
      }
    } else {
      // Refresh comparison grid
      const target = snap.others.find((p) => p.playerId === prevValue) ?? null;
      if (compareGridRef.el) buildCompareGrid(snap.self, target, compareGridRef.el);
      // Update floating card if open
      if (isPlayerCompareCardOpen() && getCompareTargetPlayerId() !== prevValue && prevValue) {
        setCompareTarget(prevValue);
      }
    }
  }

  function initCompareSection(): void {
    compareSection.innerHTML = '';
    appendSectionHeader(compareSection, t('feature.statsHub.economy.compareHeader'));

    // Dropdown row
    const dropdownRow = document.createElement('div');
    dropdownRow.style.cssText = 'display:flex;align-items:center;gap:6px;margin-top:6px;';

    const select = document.createElement('select');
    select.style.cssText = [
      'flex:1',
      'background:rgba(18,20,26,0.95)',
      'border:1px solid rgba(143,130,255,0.25)',
      'border-radius:6px',
      'color:var(--qpm-text)',
      'font-size:12px',
      'padding:5px 8px',
      'outline:none',
      'cursor:pointer',
      'appearance:auto',
      'color-scheme:dark',
    ].join(';');
    compareSelectRef.el = select;

    // Pop-out button
    const popBtn = document.createElement('button');
    popBtn.type = 'button';
    popBtn.title = t('feature.statsHub.economy.popOutComparison');
    const cardOpen = isPlayerCompareCardOpen();
    popBtn.style.cssText = `background:none;border:1px solid rgba(143,130,255,${cardOpen ? '0.5' : '0.25'});border-radius:4px;color:rgba(224,224,224,${cardOpen ? '0.8' : '0.45'});font-size:11px;cursor:pointer;padding:2px 5px;flex-shrink:0;transition:color 0.12s,border-color 0.12s;line-height:1;`;
    popBtn.textContent = '\u2197';
    popBtn.addEventListener('mouseenter', () => {
      popBtn.style.color = 'var(--qpm-text)';
      popBtn.style.borderColor = 'rgba(143,130,255,0.6)';
    });
    popBtn.addEventListener('mouseleave', () => {
      const isOpen = isPlayerCompareCardOpen();
      popBtn.style.color = `rgba(224,224,224,${isOpen ? '0.8' : '0.45'})`;
      popBtn.style.borderColor = `rgba(143,130,255,${isOpen ? '0.5' : '0.25'})`;
    });
    popBtn.addEventListener('click', () => {
      const targetId = select.value;
      if (!targetId) return;
      togglePlayerCompareCard(targetId);
      const isOpen = isPlayerCompareCardOpen();
      popBtn.style.color = `rgba(224,224,224,${isOpen ? '0.8' : '0.45'})`;
      popBtn.style.borderColor = `rgba(143,130,255,${isOpen ? '0.5' : '0.25'})`;
    });

    dropdownRow.appendChild(select);
    dropdownRow.appendChild(popBtn);
    compareSection.appendChild(dropdownRow);

    // Comparison grid container
    const gridContainer = document.createElement('div');
    compareGridRef.el = gridContainer;
    compareSection.appendChild(gridContainer);

    // Select change handler
    select.addEventListener('change', () => {
      const targetId = select.value;
      if (!targetId) {
        gridContainer.innerHTML = '';
        return;
      }
      const snap = getRoomPlayersSnapshot();
      const target = snap.others.find((p) => p.playerId === targetId) ?? null;
      buildCompareGrid(snap.self, target, gridContainer);
      // Update floating card if open
      if (isPlayerCompareCardOpen()) {
        setCompareTarget(targetId);
      }
    });

    // Initial dropdown populate
    updateCompareDropdown(getRoomPlayersSnapshot());

    // Subscribe to room player changes
    const unsubRoom = onRoomPlayersChange((snap) => {
      updateCompareDropdown(snap);
    });
    compareCleanups.push(unsubRoom);
  }

  function render(snapshot: EconomySnapshot): void {
    updateBalanceChip(coinsRefs, formatCoinsAbbreviated(snapshot.coins.balance), '#ffd600', snapshot.coins.rate, snapshot.coins.connected);
    updateBalanceChip(creditsRefs, formatCoinsAbbreviated(snapshot.credits.balance), '#42a5f5', null, snapshot.credits.connected);
    updateBalanceChip(dustRefs, formatCoinsAbbreviated(snapshot.dust.balance), '#ab47bc', snapshot.dust.rate, snapshot.dust.connected);
    updateAssetValues();

    spendingSection.innerHTML = '';
    txSection.innerHTML = '';

    const totalData = snapshot.spending.total;
    const hasSpending = totalData.coins > 0 || totalData.credits > 0 || totalData.dust > 0;
    const query = search?.get() ?? '';
    const matches = (text: string): boolean => !query || text.toLowerCase().includes(query);
    let shownRows = 0;

    if (hasSpending) {
      const categories: Array<{ key: ShopCategoryKey; label: string }> = [
        { key: 'seeds', label: t('feature.statsHub.economy.seeds') },
        { key: 'eggs', label: t('feature.statsHub.economy.eggs') },
        { key: 'tools', label: t('feature.statsHub.economy.tools') },
        { key: 'decor', label: t('feature.statsHub.economy.decor') },
      ];

      const list = document.createElement('div');
      list.style.cssText = 'display:flex;flex-direction:column;gap:3px;';

      for (const cat of categories) {
        const d = snapshot.spending.byCategory[cat.key];
        if (!d || (d.coins === 0 && d.credits === 0 && d.dust === 0) || !matches(cat.label)) continue;
        list.appendChild(spendingRow(cat.label, d.coins, d.credits, d.dust));
        shownRows++;
      }

      const totalLabel = t('feature.statsHub.economy.total');
      if (matches(totalLabel)) {
        const totEl = spendingRow(totalLabel, totalData.coins, totalData.credits, totalData.dust);
        totEl.style.borderTop = '1px solid rgba(143,130,255,0.12)';
        totEl.style.paddingTop = '4px';
        totEl.style.marginTop = '2px';
        totEl.style.fontWeight = '700';
        list.appendChild(totEl);
        shownRows++;
      }

      if (list.childElementCount > 0) {
        appendSectionHeader(spendingSection, t('feature.statsHub.economy.sessionSpending'));
        spendingSection.appendChild(list);
      }
    }

    const transactions = query ? snapshot.transactions.filter((tx) => matches(transactionLabel(tx))) : snapshot.transactions;
    if (transactions.length > 0) {
      appendSectionHeader(txSection, t('feature.statsHub.economy.recentActivity'));

      const txList = document.createElement('div');
      txList.style.cssText = 'display:flex;flex-direction:column;';

      for (const tx of transactions.slice(0, 20)) {
        txList.appendChild(buildTransactionRow(tx));
      }
      txSection.appendChild(txList);
      shownRows += transactions.length;
    }
    if (query && shownRows === 0 && (hasSpending || snapshot.transactions.length > 0)) {
      txSection.appendChild(createEmptyState(t('feature.statsHub.noMatches', { q: query })));
    } else if (transactions.length === 0 && !hasSpending) {
      const note = document.createElement('div');
      note.style.cssText = 'color:rgba(224,224,224,0.3);font-size:12px;padding:8px 0;';
      note.textContent = t('feature.statsHub.economy.noActivity');
      txSection.appendChild(note);
    }
  }

  const unsub = subscribeEconomy(render);
  const unsubSearch = search?.onChange(() => { render(getEconomySnapshot()); }) ?? null;

  // Start room player economy and build section
  void startRoomPlayerEconomy().then(() => {
    roomEconStarted = true;
    initCompareSection();
  });

  return () => {
    unsub();
    unsubSearch?.();
    unsubGarden();
    unsubInventory();
    unsubPets();
    unsubFriendBonus();
    unsubStorage();
    debouncedAssetUpdate.cancel();
    unsubDdG();
    unsubDdI();
    unsubDdP();
    unsubDdB();
    unsubDdS();
    debouncedDropdownRefresh.cancel();
    gardenDd.destroy();
    invDd.destroy();
    nwDd.destroy();
    compareCleanups.forEach((fn) => fn());
    compareCleanups.length = 0;
  };
}
