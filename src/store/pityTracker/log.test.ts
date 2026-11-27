import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RarePatchPair } from '../../catalogs/logic/rarePatchPairsCatalog';

let pairs: readonly RarePatchPair[] | null = null;
let settled = false;

vi.mock('../../catalogs/logic/rarePatchPairsCatalog', () => ({
  getRarePatchPairs: () => pairs,
  areRarePatchPairsSettled: () => settled,
}));
vi.mock('../../catalogs/gameCatalogs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../catalogs/gameCatalogs')>()),
  getPlantSpecies: () => ({}),
}));

const { MAX_LOG_ENTRIES, ctx, defaultState } = await import('./state');
const { trimLog } = await import('./log');
const { applyPendingRebuild } = await import('./rebuild');
type PullLogEntry = import('./log').PullLogEntry;

const GAME_PAIRS: RarePatchPair[] = [
  { patch: 'Daisy', rare: 'PurpleDaisy' },
  { patch: 'Emberbloom', rare: 'Embercrown' },
];

const variant = (i: string, t: number): PullLogEntry => ({ t, k: 'seed', i, r: 'variant', h: null, g: 0 });
const filler = (n: number, from: number): PullLogEntry[] =>
  Array.from({ length: n }, (_, j) => ({ t: from + j, k: 'seed', i: 'Carrot', r: 'mutation', h: null, g: 0 }));

beforeEach(() => {
  pairs = null;
  settled = false;
  ctx.state = defaultState();
  ctx.log = [];
  ctx.pendingRebuild = null;
  ctx.write = null;
});

describe('pull log and the game pair table (DAT-8 T2)', () => {
  it('holds a fold of an unknown variant roll until the pairs settle, then counts it', () => {
    ctx.log = [variant('Emberbloom', 1), ...filler(MAX_LOG_ENTRIES, 2)];
    trimLog();
    expect(ctx.log).toHaveLength(MAX_LOG_ENTRIES + 1);
    expect(ctx.state.checkpoint.counters['seed:Emberbloom:Embercrown']).toBeUndefined();

    pairs = GAME_PAIRS;
    settled = true;
    trimLog();
    expect(ctx.log).toHaveLength(MAX_LOG_ENTRIES);
    expect(ctx.state.checkpoint.counters['seed:Emberbloom:Embercrown']).toMatchObject({ misses: 1, totalPulls: 1 });
  });

  it('folds literal pairs while the table is still loading', () => {
    ctx.log = [variant('Daisy', 1), ...filler(MAX_LOG_ENTRIES, 2)];
    trimLog();
    expect(ctx.log).toHaveLength(MAX_LOG_ENTRIES);
    expect(ctx.state.checkpoint.counters['seed:Daisy:PurpleDaisy']).toMatchObject({ misses: 1 });
  });

  it('replays literal pairs the game table no longer lists', () => {
    pairs = [{ patch: 'Emberbloom', rare: 'Embercrown' }];
    settled = true;
    ctx.log = [variant('Daisy', 1), ...filler(MAX_LOG_ENTRIES, 2)];
    trimLog();
    expect(ctx.state.checkpoint.counters['seed:Daisy:PurpleDaisy']).toMatchObject({ misses: 1 });
  });

  it('folds once the table settled unread, so the log stays bounded', () => {
    settled = true;
    ctx.log = [variant('Emberbloom', 1), ...filler(MAX_LOG_ENTRIES, 2)];
    trimLog();
    expect(ctx.log).toHaveLength(MAX_LOG_ENTRIES);
  });

  it('waits to replay a merged log until the pairs settle', () => {
    ctx.pendingRebuild = { dropped: 0 };
    ctx.log = [variant('Emberbloom', 1)];
    expect(applyPendingRebuild()).toBe(false);
    expect(ctx.pendingRebuild).not.toBeNull();

    pairs = GAME_PAIRS;
    settled = true;
    expect(applyPendingRebuild()).toBe(true);
    expect(ctx.state.counters['seed:Emberbloom:Embercrown']).toMatchObject({ misses: 1 });
  });
});
