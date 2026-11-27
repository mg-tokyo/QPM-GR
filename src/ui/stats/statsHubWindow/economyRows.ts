// Economy tab rows: balance chip, spending row, transaction row, compare grid.

import { t } from '../../../i18n';
import { formatCoinsAbbreviated } from '../../../features/economy/valueCalculator';
import { toggleValueCard, isValueCardOpen, type ValueCardType } from '../../economy/valueFloatingCard';
import type { Transaction } from '../../../store/economyTracker';
import type { RoomPlayerEconomy } from '../../../features/economy/roomPlayerEconomy';
import { CURRENCY_LABELS } from './constants';
import { currencyIcon, chipIcon } from './spriteHelpers';
import { timeAgo, inlineVal } from './styleHelpers';

// ---------------------------------------------------------------------------
// Balance chip
// ---------------------------------------------------------------------------

/** Balance chip — currency sprite + value + label + optional rate + pop-out button */
export interface BalanceChipRefs {
  el: HTMLElement;
  num: HTMLElement;
  note: HTMLElement;
  rateEl: HTMLElement;
}

export function balanceChip(label: string, cardType: ValueCardType): BalanceChipRefs {
  const el = document.createElement('div');
  el.style.cssText = 'background:rgba(255,255,255,0.05);border:1px solid rgba(143,130,255,0.14);border-radius:8px;padding:7px 10px;display:flex;align-items:center;gap:7px;min-width:0;';

  // Sprite icon (compact) — card-type-aware
  el.appendChild(chipIcon(cardType, 22));

  // Text column
  const col = document.createElement('div');
  col.style.cssText = 'display:flex;flex-direction:column;gap:1px;flex:1;min-width:0;overflow:hidden;';

  const num = document.createElement('div');
  num.setAttribute('data-value-num', '');
  num.style.cssText = 'font-size:15px;font-weight:700;line-height:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
  col.appendChild(num);

  const lbl = document.createElement('div');
  lbl.style.cssText = 'font-size:10px;font-weight:600;color:rgba(224,224,224,0.5);white-space:nowrap;';
  lbl.textContent = label;
  col.appendChild(lbl);

  const note = document.createElement('div');
  note.style.cssText = 'font-size:9px;color:rgba(224,224,224,0.35);display:none;';
  note.textContent = t('feature.statsHub.economy.notConnected');
  col.appendChild(note);

  const rateEl = document.createElement('div');
  rateEl.style.cssText = 'font-size:9px;font-weight:600;white-space:nowrap;display:none;';
  col.appendChild(rateEl);

  el.appendChild(col);

  const popBtn = document.createElement('button');
  popBtn.type = 'button';
  popBtn.title = t('feature.statsHub.economy.popOut', { label });
  const applyPopBtnStyle = (): void => {
    const open = isValueCardOpen(cardType);
    popBtn.style.cssText = `background:none;border:1px solid rgba(143,130,255,${open ? '0.5' : '0.25'});border-radius:4px;color:rgba(224,224,224,${open ? '0.8' : '0.45'});font-size:11px;cursor:pointer;padding:1px 4px;flex-shrink:0;transition:color 0.12s,border-color 0.12s;line-height:1;`;
  };
  applyPopBtnStyle();
  popBtn.textContent = '\u2197';
  popBtn.addEventListener('mouseenter', () => {
    popBtn.style.color = 'var(--qpm-text)';
    popBtn.style.borderColor = 'rgba(143,130,255,0.6)';
  });
  popBtn.addEventListener('mouseleave', applyPopBtnStyle);
  popBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    toggleValueCard(cardType);
    applyPopBtnStyle();
  });
  el.appendChild(popBtn);

  return { el, num, note, rateEl };
}

export function updateBalanceChip(
  refs: BalanceChipRefs, value: string, accentColor: string, rate: number | null, connected: boolean,
): void {
  refs.el.style.background = connected ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.03)';
  refs.num.style.color = connected ? accentColor : 'rgba(224,224,224,0.4)';
  refs.num.textContent = connected ? value : '—';
  refs.note.style.display = connected ? 'none' : '';
  if (connected && rate != null && Math.abs(rate) >= 1) {
    const sign = rate >= 0 ? '+' : '';
    refs.rateEl.style.color = rate >= 0 ? 'var(--qpm-positive)' : 'var(--qpm-danger)';
    refs.rateEl.textContent = `${sign}${formatCoinsAbbreviated(Math.round(rate))}/hr`;
    refs.rateEl.style.display = '';
  } else {
    refs.rateEl.style.display = 'none';
  }
}

// ---------------------------------------------------------------------------
// Spending row
// ---------------------------------------------------------------------------

/** Compact spending row — label + inline coin/credit/dust values */
export function spendingRow(label: string, coins: number, credits: number, dust: number): HTMLElement {
  const row = document.createElement('div');
  row.style.cssText = 'display:flex;align-items:center;gap:8px;font-size:12px;color:rgba(224,224,224,0.6);padding:2px 0;';

  const lbl = document.createElement('span');
  lbl.style.cssText = 'min-width:50px;color:rgba(224,224,224,0.5);';
  lbl.textContent = label;
  row.appendChild(lbl);

  if (coins > 0) row.appendChild(inlineVal(formatCoinsAbbreviated(coins), '#ffd600'));
  if (credits > 0) row.appendChild(inlineVal(formatCoinsAbbreviated(credits) + ' cr', '#42a5f5'));
  if (dust > 0) row.appendChild(inlineVal(formatCoinsAbbreviated(dust) + ' dust', '#ab47bc'));

  return row;
}

// ---------------------------------------------------------------------------
// Transaction row
// ---------------------------------------------------------------------------

/** The text a transaction row shows: the WS context when there is one, else a generic earned/spent line. */
export function transactionLabel(tx: Transaction): string {
  if (tx.context) return tx.context;
  const label = CURRENCY_LABELS[tx.currency] ?? t('feature.statsHub.economy.currency');
  return tx.amount > 0 ? t('feature.statsHub.economy.earned', { label }) : t('feature.statsHub.economy.spent', { label });
}

export function buildTransactionRow(tx: Transaction): HTMLElement {
  const row = document.createElement('div');
  row.style.cssText = [
    'display:flex',
    'align-items:center',
    'gap:8px',
    'padding:5px 0',
    'border-bottom:1px solid rgba(255,255,255,0.04)',
  ].join(';');

  const isIncome = tx.amount > 0;

  row.appendChild(currencyIcon(tx.currency, 20));

  const desc = document.createElement('span');
  desc.style.cssText = 'font-size:12px;color:rgba(224,224,224,0.65);flex:1;';
  desc.textContent = transactionLabel(tx);
  row.appendChild(desc);

  // Amount (green for income, red for expense)
  const amountEl = document.createElement('span');
  const sign = isIncome ? '+' : '';
  amountEl.style.cssText = `font-size:12px;font-weight:700;color:${isIncome ? 'var(--qpm-positive)' : 'var(--qpm-danger)'};white-space:nowrap;`;
  amountEl.textContent = `${sign}${formatCoinsAbbreviated(Math.round(tx.amount))}`;
  row.appendChild(amountEl);

  // Time
  const timeEl = document.createElement('span');
  timeEl.style.cssText = 'font-size:10px;color:rgba(224,224,224,0.3);white-space:nowrap;flex-shrink:0;margin-left:4px;';
  timeEl.textContent = timeAgo(tx.timestamp);
  row.appendChild(timeEl);

  return row;
}

// ---------------------------------------------------------------------------
// Compare grid
// ---------------------------------------------------------------------------

export function buildCompareGrid(self: RoomPlayerEconomy | null, target: RoomPlayerEconomy | null, parent: HTMLElement): void {
  parent.innerHTML = '';
  if (!target || !self) return;

  const grid = document.createElement('div');
  grid.style.cssText = 'display:grid;grid-template-columns:52px 1fr 1fr 1fr;gap:3px 6px;font-size:12px;margin-top:8px;';

  // Header
  const hdr = document.createElement('div');
  hdr.style.cssText = 'display:contents;font-size:10px;font-weight:700;color:rgba(224,224,224,0.55);';
  for (const text of ['', t('feature.statsHub.economy.you'), t('feature.statsHub.economy.them'), t('feature.statsHub.economy.delta')]) {
    const el = document.createElement('span');
    el.textContent = text;
    el.style.textAlign = text === '' ? 'left' : 'right';
    el.style.paddingBottom = '3px';
    el.style.borderBottom = '1px solid rgba(143,130,255,0.1)';
    hdr.appendChild(el);
  }
  grid.appendChild(hdr);

  function addRow(label: string, myVal: number, theirVal: number, useInt: boolean): void {
    const fmt = useInt ? (n: number) => String(Math.round(n)) : formatCoinsAbbreviated;
    const diff = myVal - theirVal;
    const deltaSign = diff > 0 ? '+' : '';
    const deltaColor = Math.abs(diff) < 1 ? 'rgba(224,224,224,0.35)' : diff > 0 ? 'var(--qpm-positive)' : 'var(--qpm-danger)';
    const deltaText = Math.abs(diff) < 1 ? '\u2014' : `${deltaSign}${fmt(Math.round(diff))}`;

    const row = document.createElement('div');
    row.style.cssText = 'display:contents;';

    const metricEl = document.createElement('span');
    metricEl.style.cssText = 'color:rgba(224,224,224,0.5);font-weight:600;padding:2px 0;';
    metricEl.textContent = label;
    row.appendChild(metricEl);

    const myEl = document.createElement('span');
    myEl.style.cssText = 'text-align:right;color:var(--qpm-gold);font-weight:700;padding:2px 0;';
    myEl.textContent = fmt(myVal);
    row.appendChild(myEl);

    const theirEl = document.createElement('span');
    theirEl.style.cssText = 'text-align:right;color:var(--qpm-text);font-weight:700;padding:2px 0;';
    theirEl.textContent = fmt(theirVal);
    row.appendChild(theirEl);

    const deltaEl = document.createElement('span');
    deltaEl.style.cssText = `text-align:right;font-weight:700;font-size:10px;padding:2px 0;color:${deltaColor};`;
    deltaEl.textContent = deltaText;
    row.appendChild(deltaEl);

    grid.appendChild(row);
  }

  addRow(t('feature.statsHub.economy.coins'), self.coins, target.coins, false);
  addRow(t('feature.statsHub.economy.garden'), self.gardenValue, target.gardenValue, false);
  addRow(t('feature.statsHub.economy.invAbbrev'), self.inventoryValue + self.storageValue, target.inventoryValue + target.storageValue, false);
  addRow(t('feature.statsHub.economy.pets'), self.petCount, target.petCount, true);
  addRow(t('feature.statsHub.economy.worth'),
    (self.coins || 0) + (self.gardenValue || 0) + (self.growingCropsValue || 0) + (self.placedDecorValue || 0) + (self.inventoryValue || 0) + (self.storageValue || 0) + (self.activePetsValue || 0),
    (target.coins || 0) + (target.gardenValue || 0) + (target.growingCropsValue || 0) + (target.placedDecorValue || 0) + (target.inventoryValue || 0) + (target.storageValue || 0) + (target.activePetsValue || 0),
    false);

  parent.appendChild(grid);
}
