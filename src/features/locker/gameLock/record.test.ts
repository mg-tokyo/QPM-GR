import { beforeEach, describe, expect, it, vi } from 'vitest';

const mem = new Map<string, unknown>();
vi.mock('../../../utils/storage', () => ({
  storage: {
    get: (k: string, d: unknown = null) => (mem.has(k) ? mem.get(k) : d),
    set: (k: string, v: unknown) => { mem.set(k, v); },
  },
}));

const { GAME_LOCKS_KEY, forgetReleased, getReleased, loadOwned, saveOwned, setReleased } = await import('./record');

describe('game-lock record (GRD-1.2)', () => {
  beforeEach(() => {
    mem.clear();
    forgetReleased();
  });

  it('keeps owned slots per player under qpm.locker.gameLocks.v1', () => {
    saveOwned('p1', ['g:2|0|5', 'g:1|0|5', 'g:1|0|5']);
    saveOwned('p2', ['g:9|1|7']);
    expect(mem.get(GAME_LOCKS_KEY)).toEqual({ p1: { owned: ['g:1|0|5', 'g:2|0|5'] }, p2: { owned: ['g:9|1|7'] } });
    expect([...loadOwned('p1')]).toEqual(['g:1|0|5', 'g:2|0|5']);
    expect(loadOwned('nobody').size).toBe(0);
  });

  it('drops a player whose list empties, and writes nothing for an unknown empty player', () => {
    saveOwned('p1', ['g:1|0|5']);
    saveOwned('p1', []);
    expect(mem.get(GAME_LOCKS_KEY)).toEqual({});
    mem.clear();
    saveOwned('p3', []);
    expect(mem.has(GAME_LOCKS_KEY)).toBe(false);
  });

  it('reads past a damaged saved value', () => {
    mem.set(GAME_LOCKS_KEY, { p1: { owned: ['g:1|0|5', 4, null] }, p2: 'junk', p3: { owned: 'x' } });
    expect([...loadOwned('p1')]).toEqual(['g:1|0|5']);
    expect(loadOwned('p2').size).toBe(0);
    mem.set(GAME_LOCKS_KEY, ['not', 'a', 'map']);
    expect(loadOwned('p1').size).toBe(0);
  });

  it('hand-unlocked slots are per player, session only, and cleared together', () => {
    setReleased('p1', ['g:1|0|5']);
    setReleased('p2', ['g:2|0|5']);
    expect([...getReleased('p1')]).toEqual(['g:1|0|5']);
    expect(mem.size).toBe(0);
    forgetReleased();
    expect(getReleased('p1').size).toBe(0);
    expect(getReleased('p2').size).toBe(0);
  });
});
