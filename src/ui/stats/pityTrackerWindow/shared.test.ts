import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../catalogs/logic/rarePatchPairsCatalog', () => ({
  getRarePatchPairs: () => null,
  areRarePatchPairsSettled: () => false,
}));
vi.mock('../../../utils/game/catalogHelpers', () => ({ getEggSafe: () => null, getItemSafe: () => null, getPlantSafe: () => null }));
vi.mock('../../../sprite-v2/compat', () => ({ getAnySpriteDataUrl: () => '', getProduceSpriteDataUrlWithMutations: () => '' }));
vi.mock('../../../store/pityTracker', async () => {
  const gc = await import('../../../store/pityTracker/gameCounters');
  return { getGamePityCounts: () => null, pityCountFor: gc.pityCountFor, pityGapFor: () => 7 };
});

const { defaultState } = await import('../../../store/pityTracker/state');
const { parseGamePityCounters } = await import('../../../store/pityTracker/gameCounters');
const { outcomeProgress } = await import('./shared');

const RAINBOW = { outcomeId: 'Rainbow', roll: 'mutation' as const, chance: 0.001, thresholdPulls: 2000 };
const GOLD = { outcomeId: 'Gold', roll: 'mutation' as const, chance: 0.01, thresholdPulls: 200 };
const ROW = { kind: 'egg' as const, id: 'CommonEgg' };

const state = defaultState();
state.account = { createdAt: Date.UTC(2025, 0, 1), fetchedAt: 0 };
state.counters['egg:CommonEgg:Rainbow'] = {
  misses: 55, hits: 0, totalPulls: 55, lastHitAt: null, lastPullAt: null, observedSince: 0, correction: -3, gapBase: 0,
};
const GAME = parseGamePityCounters({ egg: { CommonEgg: { growthMutation: { Gold: 33, Rainbow: 1055 } } } });

describe('outcomeProgress (DAT-9.2)', () => {
  it('uses the game count and drops gap/correction when the game sends one', () => {
    expect(outcomeProgress(ROW, RAINBOW, state, GAME)).toMatchObject({
      observed: true, fromGame: true, estimate: 1055, proximity: 'close', gap: 0, corrected: false,
    });
  });

  it('keeps the QPM estimate, gap and correction without game counts', () => {
    expect(outcomeProgress(ROW, RAINBOW, state, null)).toMatchObject({
      observed: true, fromGame: false, estimate: 1000 + 55 - 3, gap: 7, corrected: true,
    });
  });

  it('shows a game-only outcome QPM never saw', () => {
    expect(outcomeProgress(ROW, GOLD, state, GAME)).toMatchObject({ observed: false, fromGame: true, estimate: 33, counter: null });
  });

  it('is empty with neither source', () => {
    expect(outcomeProgress(ROW, GOLD, state, null)).toMatchObject({ observed: false, fromGame: false, estimate: 0, proximity: 'far' });
  });
});
