import type { AddLiveCleanup } from './tileStatusTypes';
import { setStatusText, truncateStatusText, getCurrentVersion } from './tileStatuses';
import { logTileImportFailed } from './tileHealth';

interface CountedOutcome { itemId: string; outcomeId: string; count: number; thresholdPulls: number }

export interface PityTileSummary {
  /** Outcomes whose next pull is guaranteed. */
  due: number;
  /** Closest to its guarantee as a share of the threshold (a due one when any is due). */
  best: { item: string; outcome: string; misses: number; threshold: number };
}

export function summarizePityTile(
  outcomes: Iterable<CountedOutcome>, isDue: (misses: number, threshold: number) => boolean,
): PityTileSummary | null {
  type Pick = { o: CountedOutcome; ratio: number };
  let due = 0;
  let bestDue: Pick | null = null;
  let bestAny: Pick | null = null;
  for (const o of outcomes) {
    const ratio = o.count / o.thresholdPulls;
    // A small threshold can be due at a lower ratio than a big one that is not, so due ones rank apart.
    if (isDue(o.count, o.thresholdPulls)) {
      due += 1;
      if (!bestDue || ratio > bestDue.ratio) bestDue = { o, ratio };
    }
    if (!bestAny || ratio > bestAny.ratio) bestAny = { o, ratio };
  }
  const pick = bestDue ?? bestAny;
  if (!pick) return null;
  return { due, best: { item: pick.o.itemId, outcome: pick.o.outcomeId, misses: pick.o.count, threshold: pick.o.thresholdPulls } };
}

export function startPityStatus(el: HTMLElement, addLiveCleanup: AddLiveCleanup, version: number): void {
  Promise.all([
    import('../../store/pityTracker'),
    import('../../catalogs/pityThresholds'),
    import('../../i18n'),
  ]).then(([pity, thresholds, { t }]) => {
    if (version !== getCurrentVersion()) return;
    const render = (): void => {
      if (version !== getCurrentVersion()) return;
      // Counts are the game's when it sends them, else QPM's estimate (DAT-9).
      const summary = summarizePityTile(pity.pityCountedOutcomes(pity.getPitySnapshot()), thresholds.isPityDue);
      if (!summary) {
        setStatusText(el, t('feature.pity.tileIdle'), 'muted');
        return;
      }
      const { best } = summary;
      if (summary.due > 0) {
        setStatusText(el, truncateStatusText(t('feature.pity.tileDue', { count: summary.due, item: best.item, outcome: best.outcome })), 'positive');
        return;
      }
      const proximity = thresholds.getPityProximity(best.misses, best.threshold);
      setStatusText(
        el,
        truncateStatusText(t('feature.pity.tileStatus', { item: best.item, outcome: best.outcome, misses: best.misses, threshold: best.threshold })),
        proximity === 'imminent' ? 'positive' : 'normal',
      );
    };
    const unsubscribe = pity.subscribePity(render);
    addLiveCleanup(version, unsubscribe);
  }).catch((err) => logTileImportFailed('pity-tracker', err));
}
