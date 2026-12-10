import { describe, expect, it } from 'vitest';
import {
  CHUNK_MS,
  MAX_TOTAL_MINUTES,
  addSample,
  flushDrainLearner,
  learnedPerMinute,
  mergeDrainTotals,
  normalizeTotals,
  stepDrainLearner,
  type DrainLearnerState,
  type DrainReading,
} from './learner';

const MIN = 60_000;
const r = (value: number, modifier: string | null = null, petId = 'p1', species = 'Chicken'): DrainReading => ({ petId, species, value, modifier });

/** Feeds one reading per minute from `values`, starting at t = 0. */
function run(state: DrainLearnerState, values: readonly (number | DrainReading)[]) {
  return values.flatMap((v, i) => stepDrainLearner(state, [typeof v === 'number' ? r(v) : v], i * MIN));
}

describe('hunger drain learner', () => {
  it('a feed ends a falling stretch and starts a new one', () => {
    const state: DrainLearnerState = new Map();
    const out = run(state, [100, 90, 80, 70, 100, 95]);
    expect(out).toEqual([{ species: 'Chicken', modifier: null, drop: 30, minutes: 3 }]);
    expect(state.get('p1')).toMatchObject({ startValue: 100, lastValue: 95, startAt: 4 * MIN, lastAt: 5 * MIN });
  });

  it('stretches under two minutes are dropped', () => {
    const out = run(new Map(), [100, 95, 100]);
    expect(out).toEqual([]);
  });

  it('minutes resting at 0 do not count', () => {
    const state: DrainLearnerState = new Map();
    run(state, [30, 20, 10, 0, 0, 0, 0]);
    expect(flushDrainLearner(state)).toEqual([{ species: 'Chicken', modifier: null, drop: 30, minutes: 3 }]);
    expect(state.size).toBe(0);
  });

  it('a long stretch is banked in ten-minute chunks', () => {
    const values = Array.from({ length: 12 }, (_, i) => 120 - i);
    const out = run(new Map(), values);
    expect(out).toEqual([{ species: 'Chicken', modifier: null, drop: CHUNK_MS / MIN, minutes: 10 }]);
  });

  it('a modifier change closes the stretch; modified stretches carry their reason', () => {
    const state: DrainLearnerState = new Map();
    const out = run(state, [100, 90, 80, r(75, 'boost:HungerBoostII'), r(70, 'boost:HungerBoostII'), r(65, 'boost:HungerBoostII'), r(60, 'boost:HungerBoostII'), r(55)]);
    expect(out).toEqual([
      { species: 'Chicken', modifier: null, drop: 20, minutes: 2 },
      { species: 'Chicken', modifier: 'boost:HungerBoostII', drop: 15, minutes: 3 },
    ]);
  });

  it('a pet leaving the team closes its stretch', () => {
    const state: DrainLearnerState = new Map();
    run(state, [100, 90, 80]);
    expect(stepDrainLearner(state, [], 3 * MIN)).toEqual([{ species: 'Chicken', modifier: null, drop: 20, minutes: 2 }]);
    expect(state.size).toBe(0);
  });

  it('totals weight recent minutes past the cap and need five minutes before use', () => {
    let totals = addSample({}, { species: 'Chicken', modifier: null, drop: 8, minutes: 4 });
    expect(learnedPerMinute(totals.Chicken)).toBeNull();
    totals = addSample(totals, { species: 'Chicken', modifier: null, drop: 4, minutes: 2 });
    expect(learnedPerMinute(totals.Chicken)).toBe(2);
    totals = addSample({ Chicken: { drop: 1200, minutes: MAX_TOTAL_MINUTES, stretches: 60 } }, { species: 'Chicken', modifier: null, drop: 60, minutes: 10 });
    expect(totals.Chicken?.minutes).toBe(MAX_TOTAL_MINUTES);
    expect(totals.Chicken?.drop).toBeCloseTo(1260 * (MAX_TOTAL_MINUTES / 610));
    expect(totals.Chicken?.stretches).toBe(61);
  });

  it('stored copies survive a reload round trip; garbage entries are dropped', () => {
    const totals = { Chicken: { drop: 12, minutes: 6, stretches: 2 } };
    const reloaded = normalizeTotals(JSON.parse(JSON.stringify(totals)));
    expect(reloaded).toEqual(totals);
    expect(normalizeTotals({ Bee: { drop: 'x', minutes: 1, stretches: 1 }, Cow: null })).toEqual({});
    expect(normalizeTotals(null)).toEqual({});
  });

  it('merge keeps the copy with more minutes per species and is idempotent', () => {
    const a = { Chicken: { drop: 12, minutes: 6, stretches: 2 }, Bee: { drop: 50, minutes: 10, stretches: 3 } };
    const b = { Chicken: { drop: 40, minutes: 20, stretches: 5 }, Bee: { drop: 5, minutes: 2, stretches: 1 } };
    const merged = mergeDrainTotals(a, b);
    expect(merged).toEqual({ Chicken: b.Chicken, Bee: a.Bee });
    expect(mergeDrainTotals(merged, b)).toBe(merged);
    expect(mergeDrainTotals(a, a)).toBe(a);
  });
});
