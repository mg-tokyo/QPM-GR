import { createButton, createCard, createProgressBar, setButtonEnabled } from '../components';
import { NOTE_CSS, ROW_CSS } from '../autoStore/look';
import {
  isJournalCameraInBag, isJournalLogAllRunning, onJournalLogAllFinish, onJournalLogAllProgress,
  planLogAll, runJournalLogAll, stopJournalLogAll, type LogAllResult,
} from '../../features/journal/logAll';
import { getJournalSubjects, onJournalSubjectsChange, type JournalSubject } from '../../features/journal/photoSubjects';
import { getCropSpriteWithMutations, getPetSpriteWithMutations } from '../../sprite-v2/compat';
import { canvasToDataUrl } from '../../utils/dom/canvasHelpers';
import { getMutationName } from '../../utils/game/catalogHelpers';
import { t } from '../../i18n';
import { journalSpeciesName } from './filters';

const MAX_CHIPS = 12;
const MAX_TIMEOUT_MS = 2_147_483_647;

function subjectChip(subject: JournalSubject): HTMLElement {
  const chip = document.createElement('div');
  chip.style.cssText =
    'display:flex;align-items:center;gap:6px;padding:4px 8px;max-width:100%;box-sizing:border-box;' +
    'border-radius:var(--qpm-radius-sm);background:var(--qpm-surface-3);';
  const canvas = subject.journalType === 'pets'
    ? getPetSpriteWithMutations(subject.species, subject.mutations)
    : getCropSpriteWithMutations(subject.species, subject.mutations);
  const url = canvasToDataUrl(canvas);
  if (url) {
    const img = document.createElement('img');
    img.src = url;
    img.alt = '';
    img.style.cssText = 'width:24px;height:24px;object-fit:contain;flex-shrink:0;';
    chip.appendChild(img);
  }
  const parts = subject.newVariants.map(getMutationName);
  if (subject.newAbilities?.length) parts.push(t('feature.journal.newAbilities', { count: subject.newAbilities.length }));
  const label = document.createElement('span');
  label.style.cssText =
    'font-size:var(--qpm-font-caption);color:var(--qpm-text);min-width:0;' +
    'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
  label.textContent = `${journalSpeciesName(subject.journalType, subject.species)} · ${parts.join(', ')}`;
  chip.appendChild(label);
  return chip;
}

function describeResult(result: LogAllResult, plan: readonly JournalSubject[]): string {
  const kind = plan.find((s) => s.species === result.species)?.journalType ?? 'produce';
  const args = {
    count: result.logged,
    total: result.total,
    name: result.species ? journalSpeciesName(kind, result.species) : '',
    code: result.code ?? '',
  };
  switch (result.end) {
    case 'done': return t('feature.journal.logResultDone', args);
    case 'stopped': return t('feature.journal.logResultStopped', args);
    case 'refused': return t('feature.journal.logResultRefused', args);
    case 'unconfirmed': return t('feature.journal.logResultUnconfirmed', args);
    case 'noCamera': return t('feature.journal.logResultNoCamera', args);
    default: return t('feature.journal.logResultNotSent', args);
  }
}

export interface NewForJournalCard {
  root: HTMLElement;
  destroy(): void;
}

/** "New for journal (N)": what the Camera could add now, with Log all. A run outlives the card. */
export function createNewForJournalCard(onLogged: () => void): NewForJournalCard {
  const card = createCard({ title: t('feature.journal.newTitle', { count: 0 }) });
  card.root.style.marginBottom = '10px';
  card.root.style.flexShrink = '0';
  card.root.dataset.qpmJournalNew = '';

  const chips = document.createElement('div');
  chips.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;';

  const actionRow = document.createElement('div');
  actionRow.style.cssText = ROW_CSS;
  const cameraLine = document.createElement('div');
  cameraLine.style.cssText = `${NOTE_CSS}flex:1;min-width:0;`;
  const logButton = createButton(t('feature.journal.logAll', { count: 0 }), {
    variant: 'primary', size: 'sm', onClick: () => { void logAll(); },
  });
  logButton.dataset.qpmJournalLogAll = '';
  actionRow.append(cameraLine, logButton);

  const progressRow = document.createElement('div');
  progressRow.style.cssText = `${ROW_CSS}display:none;`;
  const bar = createProgressBar({ value: 0, max: 1, height: 14 });
  bar.root.style.flex = '1';
  const stopButton = createButton(t('feature.journal.logStop'), {
    variant: 'secondary', size: 'sm',
    onClick: () => { stopJournalLogAll(); setButtonEnabled(stopButton, false); },
  });
  stopButton.dataset.qpmJournalLogStop = '';
  progressRow.append(bar.root, stopButton);

  const resultLine = document.createElement('div');
  resultLine.style.cssText = `${NOTE_CSS}color:var(--qpm-text);margin-top:4px;`;
  resultLine.dataset.qpmJournalLogResult = '';
  card.body.append(chips, actionRow, progressRow, resultLine);

  let plan: JournalSubject[] = [];
  let running = isJournalLogAllRunning();
  let progress = { done: 0, total: 0 };
  let ripeTimer: number | undefined;
  let destroyed = false;

  function scheduleNextRipe(subjects: readonly JournalSubject[], now: number): void {
    if (ripeTimer !== undefined) clearTimeout(ripeTimer);
    ripeTimer = undefined;
    let next = Infinity;
    for (const s of subjects) if (s.ripeAtMs !== undefined && s.ripeAtMs > now) next = Math.min(next, s.ripeAtMs);
    if (next === Infinity) return;
    // A crop ripening changes no game state, so wake once at its ripe time instead of polling.
    ripeTimer = window.setTimeout(paintList, Math.min(next - now + 50, MAX_TIMEOUT_MS));
  }

  function paintRun(): void {
    const camera = isJournalCameraInBag();
    cameraLine.textContent = camera ? '' : t('feature.journal.needsCamera');
    logButton.textContent = t('feature.journal.logAll', { count: plan.length });
    setButtonEnabled(logButton, camera && plan.length > 0 && !running);
    progressRow.style.display = running ? 'flex' : 'none';
    bar.update(progress.done, Math.max(1, progress.total));
    bar.setLabel(progress.total > 0 ? t('feature.journal.logging', progress) : '');
    card.root.style.display = plan.length > 0 || running || resultLine.textContent ? '' : 'none';
  }

  function paintList(): void {
    if (destroyed) return;
    const now = Date.now();
    const subjects = getJournalSubjects();
    plan = planLogAll(subjects, now);
    scheduleNextRipe(subjects, now);
    card.setTitle(t('feature.journal.newTitle', { count: plan.length }));
    chips.replaceChildren(...plan.slice(0, MAX_CHIPS).map(subjectChip));
    if (plan.length > MAX_CHIPS) {
      const more = document.createElement('span');
      more.style.cssText = `${NOTE_CSS}align-self:center;`;
      more.textContent = t('feature.journal.moreSubjects', { count: plan.length - MAX_CHIPS });
      chips.appendChild(more);
    }
    paintRun();
  }

  async function logAll(): Promise<void> {
    if (running || plan.length === 0) return;
    resultLine.textContent = '';
    running = true;
    progress = { done: 0, total: plan.length };
    setButtonEnabled(stopButton, true);
    paintRun();
    const outcome = await runJournalLogAll();
    if (destroyed) return;
    if ('busy' in outcome) {
      resultLine.textContent = t('feature.journal.logAllBusy');
      paintRun();
    }
  }

  const cleanups = [
    onJournalSubjectsChange(paintList),
    onJournalLogAllProgress((next) => {
      progress = { done: next.done, total: next.total };
      if (!running) { running = true; setButtonEnabled(stopButton, true); }
      paintRun();
    }),
    onJournalLogAllFinish((result) => {
      running = false;
      progress = { done: result.logged, total: result.total };
      resultLine.textContent = describeResult(result, plan);
      paintList();
      if (result.logged > 0) onLogged();
    }),
  ];

  if (running) setButtonEnabled(stopButton, true);
  paintList();

  return {
    root: card.root,
    destroy() {
      destroyed = true;
      if (ripeTimer !== undefined) clearTimeout(ripeTimer);
      for (const off of cleanups.splice(0)) off();
    },
  };
}
