// GRD-9.3 (D3): the Seed disposal window opened from the Items hub card.

import { subscribe } from '../../core/gameState';
import {
  getLastSeedDisposal, isSeedDisposalRunning, listDisposableSeeds, onSeedDisposalFinish, onSeedDisposalProgress,
  runSeedDisposal, stopSeedDisposal, type DisposalResult,
} from '../../features/seedDisposal';
import { t } from '../../i18n';
import { getAnySpriteDataUrl } from '../../sprite-v2/compat';
import { onInventoryChange } from '../../store/inventory';
import { mountAlertSettings, type AlertLook } from '../alertCentre/settingsShell';
import { createButton, createProgressBar, createSearchInput, showConfirmDialog } from '../components';
import { itemLook, NOTE_CSS, ROW_CSS } from '../autoStore/look';
import { closeWindow, destroyWindow, isWindowOpen, openWindow } from '../core/modalWindow';
import { createSeedRowList } from './seedRows';

export const SEED_DISPOSAL_WINDOW_ID = 'qpm-seed-disposal';

const seedName = (species: string | undefined): string => (species ? itemLook('Seed', species).name : '');

function describeDisposal(result: DisposalResult): string[] {
  const args = { count: result.thrown, total: result.total, name: seedName(result.species) };
  const lines = [
    result.end === 'done' ? t('feature.seedDisposal.resultDone', args)
      : result.end === 'stopped' ? t('feature.seedDisposal.resultStopped', args)
        : result.end === 'refused' ? t('feature.seedDisposal.resultRefused', args)
          : result.end === 'unconfirmed' ? t('feature.seedDisposal.resultUnconfirmed', args)
            : t('feature.seedDisposal.resultNotSent', args),
  ];
  const back = result.putBack.filter(p => p.outcome === 'ok').reduce((sum, p) => sum + p.quantity, 0);
  const stuck = result.putBack.filter(p => p.outcome !== 'ok').reduce((sum, p) => sum + p.quantity, 0);
  if (back > 0) lines.push(t('feature.seedDisposal.putBack', { count: back }));
  if (stuck > 0) lines.push(t('feature.seedDisposal.putBackFailed', { count: stuck }));
  return lines;
}

// createButton styles `disabled` only at creation.
function setButtonEnabled(button: HTMLButtonElement, on: boolean): void {
  button.disabled = !on;
  button.style.opacity = on ? '' : '0.5';
  button.style.cursor = on ? 'pointer' : 'not-allowed';
}

function renderSeedDisposal(root: HTMLElement): () => void {
  let speciesCount = 0;
  let running = isSeedDisposalRunning();
  let progress = { done: 0, total: 0 };
  let disposed = false;

  const look: AlertLook = {
    icon: () => getAnySpriteDataUrl('sprite/ui/SeedIcon') || null,
    summary: () => (running
      ? t('feature.seedDisposal.summaryRunning', progress)
      : t('feature.seedDisposal.summary', { count: speciesCount })),
    accent: 'var(--qpm-danger)',
  };
  const shell = mountAlertSettings(root, t('feature.seedDisposal.title'), look);
  const warning = document.createElement('div');
  warning.style.cssText = NOTE_CSS;
  warning.textContent = t('feature.seedDisposal.warning');
  root.append(warning);

  // Title-less action card: the total line names it.
  const action = shell.addSection('');
  action.previousElementSibling?.remove();
  const totalRow = document.createElement('div');
  totalRow.style.cssText = ROW_CSS;
  const totalText = document.createElement('div');
  totalText.style.cssText = 'flex:1;min-width:0;font-size:12px;font-weight:600;color:var(--qpm-text);';
  totalText.dataset.qpmSeedDisposalTotal = '';
  const disposeButton = createButton(t('feature.seedDisposal.dispose'), {
    variant: 'danger', size: 'sm', onClick: () => { void dispose(); },
  });
  disposeButton.dataset.qpmSeedDisposalDispose = '';
  totalRow.append(totalText, disposeButton);

  const progressRow = document.createElement('div');
  progressRow.style.cssText = `${ROW_CSS}display:none;`;
  const bar = createProgressBar({ value: 0, max: 1, height: 14, color: 'var(--qpm-danger)' });
  bar.root.style.flex = '1';
  const stopButton = createButton(t('feature.seedDisposal.stop'), {
    variant: 'secondary', size: 'sm',
    onClick: () => { if (stopSeedDisposal()) setButtonEnabled(stopButton, false); },
  });
  stopButton.dataset.qpmSeedDisposalStop = '';
  progressRow.append(bar.root, stopButton);

  const resultLine = document.createElement('div');
  resultLine.style.cssText = `${NOTE_CSS}color:var(--qpm-text);`;
  resultLine.dataset.qpmSeedDisposalResult = '';
  action.append(totalRow, progressRow, resultLine);

  const search = createSearchInput({ placeholder: t('feature.seedDisposal.search'), onInput: v => rows.filter(v) });
  search.input.setAttribute('aria-label', t('feature.seedDisposal.search'));
  root.append(search.root);
  const rows = createSeedRowList(() => { paintTotal(); });
  shell.addSection(t('feature.seedDisposal.seedsTitle')).append(rows.element);

  function paintTotal(): void {
    const total = rows.total();
    totalText.textContent = t('feature.seedDisposal.total', { count: total });
    setButtonEnabled(disposeButton, total > 0 && !running);
  }

  function paintRunning(): void {
    progressRow.style.display = running ? 'flex' : 'none';
    bar.update(progress.done, Math.max(1, progress.total));
    bar.setLabel(progress.total > 0 ? t('feature.seedDisposal.progress', progress) : '');
    rows.setLocked(running);
    paintTotal();
    shell.refresh();
  }

  function showResult(lines: string[]): void {
    resultLine.textContent = lines.join(' ');
  }

  function paintRows(): void {
    const list = listDisposableSeeds();
    speciesCount = list.length;
    rows.update(list);
    paintTotal();
    shell.refresh();
  }

  async function dispose(): Promise<void> {
    const want = rows.want();
    const total = Object.values(want).reduce((sum, n) => sum + n, 0);
    if (total <= 0 || running) return;
    const confirmed = await showConfirmDialog({
      title: t('feature.seedDisposal.confirmTitle'),
      message: t('feature.seedDisposal.confirm', { count: total }),
      confirmLabel: t('feature.seedDisposal.confirmButton'),
      cancelLabel: t('feature.seedDisposal.cancel'),
      variant: 'danger',
      pointerOnly: true,
    });
    if (!confirmed || disposed || running) return;
    showResult([]);
    progress = { done: 0, total };
    running = true;
    setButtonEnabled(stopButton, true);
    paintRunning();
    const outcome = await runSeedDisposal(want);
    if (disposed) return;
    if ('busy' in outcome) { showResult([t('feature.seedDisposal.busy')]); return; }
    // The finish listener already wrote the result; bag-full skips come only from the plan.
    const skipped = outcome.plan.skips.filter(s => s.reason === 'bagFull')
      .map(s => t('feature.seedDisposal.skippedBagFull', { name: seedName(s.species) }));
    if (skipped.length > 0) showResult([...describeDisposal(outcome.result), ...skipped]);
  }

  const cleanups = [
    subscribe('inventory', paintRows),
    onInventoryChange(paintRows),
    onSeedDisposalProgress((next) => {
      progress = { done: next.done, total: next.total };
      if (!running) { running = true; setButtonEnabled(stopButton, true); }
      paintRunning();
    }),
    onSeedDisposalFinish((result) => {
      running = false;
      progress = { done: result.thrown, total: result.total };
      rows.clearAmounts();
      showResult(describeDisposal(result));
      paintRunning();
    }),
  ];

  const last = getLastSeedDisposal();
  if (last && !running) showResult(describeDisposal(last));
  if (running) setButtonEnabled(stopButton, true);
  paintRows();
  paintRunning();

  return () => {
    disposed = true;
    for (const off of cleanups.splice(0)) off();
    search.destroy();
    shell.destroy();
  };
}

/** A run keeps going when the window closes; reopening shows its progress. */
export function toggleSeedDisposalWindow(): void {
  if (isWindowOpen(SEED_DISPOSAL_WINDOW_ID)) {
    closeWindow(SEED_DISPOSAL_WINDOW_ID);
    return;
  }
  // Close ran the content cleanup; re-showing the hidden window would keep dead listeners.
  destroyWindow(SEED_DISPOSAL_WINDOW_ID);
  openWindow(SEED_DISPOSAL_WINDOW_ID, t('feature.seedDisposal.title'), renderSeedDisposal, '440px', '80vh');
}
