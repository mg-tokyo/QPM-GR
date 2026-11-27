import { describe, expect, it, vi } from 'vitest';

vi.mock('../../catalogs/logic/rarePatchPairsCatalog', () => ({
  getRarePatchPairs: () => null,
  areRarePatchPairsSettled: () => false,
}));

const { defaultState } = await import('./state');
const { parseGamePityCounters, pityCountedOutcomes, pityCountFor, sameGamePityCounts } = await import('./gameCounters');

// Shape and values read live 2026-11-23 (own slot `pityCounters`), trimmed.
const LIVE = {
  growSlot: {
    Daisy: { growthMutation: { Gold: 100, Rainbow: 1000 }, species: { PurpleDaisy: 250 } },
    Emberbloom: { growthMutation: { Gold: 18, Rainbow: 19 }, species: { Embercrown: 19 } },
    Ube: { growthMutation: { Gold: 100, Rainbow: 1000 }, species: {} },
  },
  egg: {
    CommonEgg: { growthMutation: { Gold: 33, Rainbow: 1055 }, species: { Bee: 12 } },
    AmberEgg: { growthMutation: { Gold: 60, Rainbow: 25 }, species: { Phoenix: 55, FireHorse: 5 } },
  },
  capsule: {
    DawnCapsule: { Ube: 40, Dawnbreaker: 200 },
    AmberCapsule: { XPShard: 20, StrengthShard: 20 },
  },
};

describe('parseGamePityCounters (DAT-9.1)', () => {
  it('maps every live section onto QPM counter keys', () => {
    const game = parseGamePityCounters(LIVE);
    expect(game?.unknownKeys).toEqual([]);
    expect(game?.counts).toMatchObject({
      'seed:Daisy:Gold': 100,
      'seed:Daisy:Rainbow': 1000,
      'seed:Daisy:PurpleDaisy': 250,
      'seed:Emberbloom:Embercrown': 19,
      'egg:CommonEgg:Bee': 12,
      'egg:CommonEgg:Rainbow': 1055,
      'egg:AmberEgg:FireHorse': 5,
      'capsule:DawnCapsule:Dawnbreaker': 200,
      'capsule:AmberCapsule:XPShard': 20,
    });
    expect(Object.keys(game?.counts ?? {})).toHaveLength(3 + 3 + 2 + 3 + 4 + 2 + 2);
  });

  it('returns null when the slot sends no counters', () => {
    expect(parseGamePityCounters(undefined)).toBeNull();
    expect(parseGamePityCounters(null)).toBeNull();
  });

  it('reports unknown sections and bad values without dropping the rest', () => {
    const game = parseGamePityCounters({
      growSlot: { Carrot: { growthMutation: { Gold: 7, Rainbow: 'x' }, extra: { A: 1 } } },
      relic: { A: 1 },
      capsule: { DawnCapsule: 5 },
    });
    expect(game?.counts).toEqual({ 'seed:Carrot:Gold': 7 });
    expect(game?.unknownKeys.sort()).toEqual(
      ['capsule.DawnCapsule', 'growSlot.Carrot.extra', 'growSlot.Carrot.growthMutation.Rainbow', 'relic'].sort(),
    );
  });

  it('compares by value', () => {
    expect(sameGamePityCounts(parseGamePityCounters(LIVE), parseGamePityCounters(structuredClone(LIVE)))).toBe(true);
    const bumped = structuredClone(LIVE);
    bumped.egg.CommonEgg.species.Bee = 13;
    expect(sameGamePityCounts(parseGamePityCounters(LIVE), parseGamePityCounters(bumped))).toBe(false);
    expect(sameGamePityCounts(null, parseGamePityCounters(LIVE))).toBe(false);
  });
});

describe('pityCountFor (DAT-9.1)', () => {
  const state = defaultState();
  state.account = { createdAt: Date.UTC(2025, 0, 1), fetchedAt: 0 };
  state.counters['egg:CommonEgg:Rainbow'] = {
    misses: 55, hits: 0, totalPulls: 55, lastHitAt: null, lastPullAt: null, observedSince: 0, correction: 0, gapBase: 0,
  };

  it('uses the game count when the game sends one', () => {
    expect(pityCountFor(state, 'egg:CommonEgg:Rainbow', 2000, parseGamePityCounters(LIVE))).toBe(1055);
    expect(pityCountFor(state, 'capsule:DawnCapsule:Ube', 80, parseGamePityCounters(LIVE))).toBe(40);
  });

  it('falls back to the estimate (launch floor + misses) without game counts', () => {
    expect(pityCountFor(state, 'egg:CommonEgg:Rainbow', 2000, null)).toBe(1000 + 55);
    expect(pityCountFor(state, 'egg:CommonEgg:Gold', 200, null)).toBeNull();
  });
});

describe('pityCountedOutcomes (DAT-9.2)', () => {
  // Capsule outcomes need no catalog (client-literal thresholds), so they run without game data loaded.
  const state = defaultState();
  state.account = { createdAt: Date.UTC(2025, 0, 1), fetchedAt: 0 };
  const counter = (misses: number, totalPulls: number) => ({
    misses, hits: 0, totalPulls, lastHitAt: null, lastPullAt: null, observedSince: 0, correction: 0, gapBase: 0,
  });
  state.counters['capsule:AmberCapsule:XPShard'] = counter(30, 30);
  state.counters['capsule:AmberCapsule:StrengthShard'] = counter(0, 0);
  const game = parseGamePityCounters({ capsule: { DawnCapsule: { Ube: 40 }, MysteryCapsule: { A: 3 } } });

  it('lists game counts plus observed counters the game omits, skipping unknown outcomes and unpulled counters', () => {
    const byKey = Object.fromEntries(pityCountedOutcomes(state, game).map((o) => [o.key, o]));
    expect(Object.keys(byKey).sort()).toEqual(['capsule:AmberCapsule:XPShard', 'capsule:DawnCapsule:Ube']);
    expect(byKey['capsule:DawnCapsule:Ube']).toMatchObject({ count: 40, thresholdPulls: 80, fromGame: true, counter: null });
    expect(byKey['capsule:AmberCapsule:XPShard']).toMatchObject({ count: 40 + 30, fromGame: false, itemId: 'AmberCapsule' });
  });

  it('prefers the game count over the estimate for the same key', () => {
    const exact = parseGamePityCounters({ capsule: { AmberCapsule: { XPShard: 12 } } });
    const [only] = pityCountedOutcomes(state, exact);
    expect(only).toMatchObject({ key: 'capsule:AmberCapsule:XPShard', count: 12, fromGame: true });
    expect(only?.counter?.misses).toBe(30);
  });
});
