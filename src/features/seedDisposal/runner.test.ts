import { describe, expect, it } from 'vitest';

import type { RoomActionVerdict } from '../../websocket/sendOutcome';
import type { DisposalStep } from './plan';
import { DISPOSAL_MAX_RETRIES, DISPOSAL_RETRY_MS, runDisposal, type DisposalProgress } from './runner';

type Verdict = RoomActionVerdict;
const OK: Verdict = { outcome: 'ok' };

interface World {
  bag: Map<string, number>;
  silo: Map<string, number>;
  sends: string[];
  sleeps: number[];
  progress: DisposalProgress[];
  stopAfterWishes: number | null;
  /** Next verdicts per kind; empty = ok. */
  wishVerdicts: Verdict[];
  takeVerdicts: Verdict[];
  putVerdicts: Verdict[];
  /** An `unknown` wish still removes the seed when true. */
  unknownApplies: boolean;
}

function world(bag: Record<string, number>, silo: Record<string, number> = {}): World {
  return {
    bag: new Map(Object.entries(bag)), silo: new Map(Object.entries(silo)), sends: [], sleeps: [], progress: [],
    stopAfterWishes: null, wishVerdicts: [], takeVerdicts: [], putVerdicts: [], unknownApplies: true,
  };
}

const add = (map: Map<string, number>, key: string, n: number): void => { map.set(key, (map.get(key) ?? 0) + n); };

function run(w: World, steps: DisposalStep[]) {
  let wishes = 0;
  return runDisposal(steps, {
    wish: (species) => {
      w.sends.push(`wish ${species}`);
      wishes++;
      const v = w.wishVerdicts.shift() ?? OK;
      if (v.outcome === 'ok' || (v.outcome === 'unknown' && w.unknownApplies)) add(w.bag, species, -1);
      return Promise.resolve(v);
    },
    take: (species, storageId, quantity) => {
      w.sends.push(`take ${species} ${storageId} ${quantity}`);
      const v = w.takeVerdicts.shift() ?? OK;
      if (v.outcome === 'ok' || v.outcome === 'unknown') { add(w.bag, species, quantity); add(w.silo, species, -quantity); }
      return Promise.resolve(v);
    },
    put: (species, storageId, quantity) => {
      w.sends.push(`put ${species} ${storageId} ${quantity}`);
      const v = w.putVerdicts.shift() ?? OK;
      if (v.outcome === 'ok') { add(w.bag, species, -quantity); add(w.silo, species, quantity); }
      return Promise.resolve(v);
    },
    bagCount: (species) => w.bag.get(species) ?? 0,
    waitFor: (check) => Promise.resolve(check()),
    sleep: (ms) => { w.sleeps.push(ms); return Promise.resolve(); },
    shouldStop: () => w.stopAfterWishes !== null && wishes >= w.stopAfterWishes,
    onProgress: (p) => { w.progress.push(p); },
  });
}

const carrot = (amount: number, pull: number): DisposalStep =>
  ({ species: 'Carrot', amount, pull, storageId: pull > 0 ? 'SeedSilo' : null });

describe('runDisposal', () => {
  it('pulls the shortfall, then throws one seed per send', async () => {
    const w = world({ Carrot: 1 }, { Carrot: 10 });
    const result = await run(w, [carrot(2, 1)]);
    expect(w.sends).toEqual(['take Carrot SeedSilo 1', 'wish Carrot', 'wish Carrot']);
    expect(result).toMatchObject({ thrown: 2, total: 2, end: 'done', bySpecies: { Carrot: 2 }, putBack: [] });
    expect(w.bag.get('Carrot')).toBe(0);
    expect(w.silo.get('Carrot')).toBe(9);
    expect(w.progress.map((p) => p.done)).toEqual([1, 2]);
  });

  it('Stop sends nothing more and puts back pulled seeds not thrown', async () => {
    const w = world({ Carrot: 0 }, { Carrot: 10 });
    w.stopAfterWishes = 1;
    const result = await run(w, [carrot(5, 5), { species: 'Aloe', amount: 1, pull: 0, storageId: null }]);
    expect(w.sends).toEqual(['take Carrot SeedSilo 5', 'wish Carrot', 'put Carrot SeedSilo 4']);
    expect(result).toMatchObject({ thrown: 1, end: 'stopped', species: 'Carrot' });
    expect(result.putBack).toEqual([{ species: 'Carrot', storageId: 'SeedSilo', quantity: 4, outcome: 'ok' }]);
    expect(w.silo.get('Carrot')).toBe(9);
  });

  it('puts back pulled − thrown, so the bag never ends above its starting count', async () => {
    const w = world({ Carrot: 2 }, { Carrot: 10 });
    w.stopAfterWishes = 1;
    const result = await run(w, [carrot(4, 2)]);
    expect(result.putBack).toEqual([{ species: 'Carrot', storageId: 'SeedSilo', quantity: 1, outcome: 'ok' }]);
    expect(w.bag.get('Carrot')).toBe(2);
  });

  it('a definite refusal stops the run and puts back', async () => {
    const w = world({ Carrot: 0 }, { Carrot: 10 });
    w.wishVerdicts = [OK, { outcome: 'refused', code: 'invalid_item' }];
    const result = await run(w, [carrot(3, 3)]);
    expect(result).toMatchObject({ thrown: 1, end: 'refused', species: 'Carrot', code: 'invalid_item' });
    expect(w.sends.at(-1)).toBe('put Carrot SeedSilo 2');
  });

  it('a refused pull throws nothing and puts nothing back', async () => {
    const w = world({ Carrot: 0 }, { Carrot: 10 });
    w.takeVerdicts = [{ outcome: 'refused', code: 'rejected' }];
    const result = await run(w, [carrot(2, 2)]);
    expect(w.sends).toEqual(['take Carrot SeedSilo 2']);
    expect(result).toMatchObject({ thrown: 0, end: 'refused', code: 'rejected', putBack: [] });
  });

  it('not-sent / not-applied sends are retried after a pause, then the run stops', async () => {
    const w = world({ Carrot: 3 });
    w.wishVerdicts = [{ outcome: 'notSent', code: 'throttled' }, OK];
    const first = await run(w, [carrot(1, 0)]);
    expect(first).toMatchObject({ thrown: 1, end: 'done' });
    expect(w.sleeps).toEqual([DISPOSAL_RETRY_MS]);

    const v = world({ Carrot: 3 });
    v.wishVerdicts = Array.from({ length: DISPOSAL_MAX_RETRIES + 1 }, (): Verdict => ({ outcome: 'notSent', code: 'rate_limited' }));
    const second = await run(v, [carrot(2, 0)]);
    expect(second).toMatchObject({ thrown: 0, end: 'notSent', code: 'rate_limited' });
    expect(v.sends).toHaveLength(DISPOSAL_MAX_RETRIES + 1);
  });

  it('a timeout counts when the bag dropped, and stops when it did not', async () => {
    const w = world({ Carrot: 3 });
    w.wishVerdicts = [{ outcome: 'unknown', code: 'timeout' }];
    expect(await run(w, [carrot(2, 0)])).toMatchObject({ thrown: 2, end: 'done' });

    const v = world({ Carrot: 3 });
    v.unknownApplies = false;
    v.wishVerdicts = [OK, { outcome: 'unknown', code: 'timeout' }];
    expect(await run(v, [carrot(3, 0)])).toMatchObject({ thrown: 1, end: 'unconfirmed', code: 'timeout' });
    expect(v.sends).toEqual(['wish Carrot', 'wish Carrot']);
  });

  it('Stop before the first send sends nothing', async () => {
    const w = world({ Carrot: 3 });
    w.stopAfterWishes = 0;
    expect(await run(w, [carrot(2, 0)])).toMatchObject({ thrown: 0, end: 'stopped' });
    expect(w.sends).toEqual([]);
  });
});
