import { describe, expect, it, vi } from 'vitest';

vi.mock('./tileStatuses', () => ({ setStatusText: () => {}, truncateStatusText: (s: string) => s, getCurrentVersion: () => 0 }));
vi.mock('./tileHealth', () => ({ logTileImportFailed: () => {} }));

const { summarizePityTile } = await import('./tileStatusPity');
const isDue = (misses: number, threshold: number) => threshold > 0 && misses >= threshold - 1;
const o = (itemId: string, outcomeId: string, count: number, thresholdPulls: number) => ({ itemId, outcomeId, count, thresholdPulls });

describe('summarizePityTile (DAT-6.2)', () => {
  it('returns null with nothing counted', () => {
    expect(summarizePityTile([], isDue)).toBeNull();
  });

  it('with nothing due, names the closest share of its threshold', () => {
    expect(summarizePityTile([o('Leek', 'Rainbow', 1765, 2000), o('CommonEgg', 'Gold', 10, 40)], isDue))
      .toEqual({ due: 0, best: { item: 'Leek', outcome: 'Rainbow', misses: 1765, threshold: 2000 } });
  });

  it('counts every due outcome and names a due one even when a non-due ratio is higher', () => {
    const summary = summarizePityTile([
      o('Leek', 'Rainbow', 1990, 2000),
      o('CommonEgg', 'Bee', 39, 40),
      o('UncommonEgg', 'Gold', 1, 2),
    ], isDue);
    expect(summary?.due).toBe(2);
    expect(summary?.best).toEqual({ item: 'CommonEgg', outcome: 'Bee', misses: 39, threshold: 40 });
  });
});
