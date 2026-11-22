// The "Sync pins to phone" click (ALR-8.3): a dry run, a confirm with counts, then the real sync.
// Shared by the alert centre card and the Phone push window.

import { getPlayerIdSync } from '../../core/playerContext';
import { getLastSync, getNightStages, saveLastSync } from '../../features/shop/phonePushPrefs';
import { runPhonePushSync } from '../../features/shop/phonePushSync';
import type { PhonePushResult } from '../../features/shop/phonePushSync';
import { t } from '../../i18n';
import { showConfirmDialog, showToast } from '../components';

export type PhonePushPhase = 'idle' | 'checking' | 'confirming' | 'syncing';

let phase: PhonePushPhase = 'idle';
const phaseListeners = new Set<(p: PhonePushPhase) => void>();

export function getPhonePushPhase(): PhonePushPhase {
  return phase;
}

export function onPhonePushPhase(cb: (p: PhonePushPhase) => void): () => void {
  phaseListeners.add(cb);
  return () => { phaseListeners.delete(cb); };
}

function setPhase(next: PhonePushPhase): void {
  phase = next;
  for (const cb of [...phaseListeners]) cb(next);
}

export function phonePushErrorText(result: PhonePushResult): string {
  const status = result.failed?.status ?? 0;
  switch (result.error) {
    case 'version-expired': return t('feature.phonePush.error.versionExpired');
    case 'network': return t('feature.phonePush.error.network');
    case 'request-failed': return t('feature.phonePush.error.requestFailed', { status });
    case 'list-failed': return t('feature.phonePush.error.listFailed', { status });
    case 'list-unreadable': return t('feature.phonePush.error.listUnreadable');
    case 'no-room': return t('feature.phonePush.error.noRoom');
    case 'no-player': return t('feature.phonePush.error.noPlayer');
    case 'rules-unavailable': return t('feature.phonePush.error.rulesUnavailable');
    case 'busy': return t('feature.phonePush.error.busy');
    default: return '';
  }
}

/** The one-line summary on the centre card and the window header. */
export function phonePushSummary(): string {
  const playerId = getPlayerIdSync();
  const last = playerId ? getLastSync(playerId) : null;
  if (!last) return t('feature.phonePush.neverSynced');
  const r = last.result;
  if (last.upToDate) return t('feature.phonePush.summaryUpToDate', { count: r.unchanged });
  const counts = { added: r.added.length, removed: r.removed.length, skipped: r.skipped.length };
  return t(r.ok ? 'feature.phonePush.summaryDone' : 'feature.phonePush.summaryStopped', counts);
}

function finish(playerId: string | null, result: PhonePushResult, upToDate: boolean): void {
  // A refusal before the list was read (no room, rules, busy) keeps the last real result on screen.
  const reachedServer = result.ok || result.failed !== null;
  if (playerId && reachedServer) saveLastSync(playerId, result, upToDate);
  if (!result.ok) {
    showToast(phonePushErrorText(result), { variant: 'error', duration: 5000 });
  } else if (upToDate) {
    showToast(t('feature.phonePush.upToDate'), { variant: 'success' });
  }
}

/** Reads the phone list, asks before sending anything, then syncs. One run at a time. */
export async function startPhonePushSync(): Promise<void> {
  if (phase !== 'idle') {
    showToast(t('feature.phonePush.error.busy'), { variant: 'info' });
    return;
  }
  const playerId = getPlayerIdSync();
  const nightStages = getNightStages();
  setPhase('checking');
  try {
    const plan = await runPhonePushSync({ nightStages, dryRun: true });
    if (!plan.ok) { finish(playerId, plan, false); return; }
    const add = plan.pending.add.length;
    const remove = plan.pending.remove.length;
    if (add === 0 && remove === 0) { finish(playerId, plan, true); return; }

    setPhase('confirming');
    const counts = t('feature.phonePush.confirmCounts', { add, remove });
    const skipped = plan.skipped.length;
    const confirmed = await showConfirmDialog({
      title: t('feature.phonePush.confirmTitle'),
      message: skipped > 0 ? `${counts} ${t('feature.phonePush.confirmSkipped', { count: skipped })}` : counts,
      confirmLabel: t('feature.phonePush.confirmSync'),
      cancelLabel: t('feature.phonePush.confirmCancel'),
      pointerOnly: true,
    });
    if (!confirmed) return;

    setPhase('syncing');
    finish(playerId, await runPhonePushSync({ nightStages, dryRun: false }), false);
  } finally {
    setPhase('idle');
  }
}
