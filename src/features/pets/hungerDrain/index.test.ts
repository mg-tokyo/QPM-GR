import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlayerScopedLayout, PlayerScopedSpec } from '../../../store/playerScoped';
import type { ActivePetInfo } from '../../../store/pets';
import type { DrainTotals } from './learner';

const captured: { spec: PlayerScopedSpec<DrainTotals> | null; layout: PlayerScopedLayout<DrainTotals> | null } = { spec: null, layout: null };
const handle = {
  start: vi.fn(),
  stop: vi.fn(),
  write: vi.fn((_value: DrainTotals) => true),
  read: vi.fn(),
  isReady: vi.fn(() => true),
  scopedKey: vi.fn(() => 'qpm.hungerDrain.v1.p1'),
};
const createPlayerScoped = vi.fn((spec: PlayerScopedSpec<DrainTotals>, layout: PlayerScopedLayout<DrainTotals>) => {
  captured.spec = spec;
  captured.layout = layout;
  return handle;
});
let petsCallback: ((infos: ActivePetInfo[]) => void) | null = null;
const onActivePetInfos = vi.fn((cb: (infos: ActivePetInfo[]) => void) => {
  petsCallback = cb;
  return () => { petsCallback = null; };
});
let crystal: number | null = 1;

vi.mock('../../../store/playerScoped', () => ({ createPlayerScoped }));
vi.mock('../../../store/pets', () => ({ onActivePetInfos }));
vi.mock('../../../store/mountState', () => ({ getRiddenPetId: () => null }));
vi.mock('../compare', () => ({ getAbilityFamilyKey: (id: string) => (id.startsWith('HungerBoost') ? 'hungerboost' : id.toLowerCase()) }));
vi.mock('../data/petAbilities', () => ({ getCrystalHungerMultiplier: () => crystal }));
vi.mock('../data/petHungerCaps', () => ({ getHungerCapForSpecies: (s: string) => (s === 'Chicken' ? 3000 : null) }));
vi.mock('../data/petHungerDepletion', () => ({ getHungerDepletionRate: (_s: string, cap: number) => cap / 60 }));

const drain = await import('./index');

function pet(value: number, abilities: string[] = []): ActivePetInfo {
  return { petId: 'p1', slotId: 's1', species: 'Chicken', hungerValue: value, abilities } as unknown as ActivePetInfo;
}

function feed(values: readonly number[], abilities: string[] = []): void {
  const now = vi.spyOn(Date, 'now');
  values.forEach((v, i) => {
    now.mockReturnValue(i * 60_000);
    petsCallback?.([pet(v, abilities)]);
  });
  now.mockRestore();
}

describe('hunger drain store', () => {
  beforeEach(() => {
    drain.stopHungerDrain();
    vi.clearAllMocks();
    crystal = 1;
    drain.startHungerDrain();
  });

  it('start twice gives one subscription and one handle; stop is idempotent', () => {
    drain.startHungerDrain();
    expect(onActivePetInfos).toHaveBeenCalledTimes(1);
    expect(createPlayerScoped).toHaveBeenCalledTimes(1);
    expect(captured.layout?.parts).toEqual(['qpm.hungerDrain.v1']);
    drain.stopHungerDrain();
    drain.stopHungerDrain();
    expect(handle.stop).toHaveBeenCalledTimes(1);
    expect(petsCallback).toBeNull();
  });

  it('falls back to the wiki rate, then uses a learned clean rate and writes it', () => {
    expect(drain.getHungerDrain('Chicken')).toEqual({ perMinute: 50, source: 'wiki' });
    expect(drain.getHungerDrain('Bee')).toBeNull();
    feed([3000, 2960, 2920, 2880, 2840, 2800, 2760, 3000]);
    expect(drain.getHungerDrain('Chicken')).toEqual({ perMinute: 40, source: 'learned' });
    expect(handle.write).toHaveBeenLastCalledWith({ Chicken: { drop: 240, minutes: 6, stretches: 1 } });
  });

  it('keeps boosted and crystal minutes aside', () => {
    feed([3000, 2970, 2940, 2910, 3000], ['HungerBoostII']);
    crystal = 0.9;
    feed([3000, 2970, 2940, 2910, 3000]);
    expect(handle.write).not.toHaveBeenCalled();
    expect(drain.getHungerDrainSnapshot().aside.map((s) => s.modifier)).toEqual(['boost:HungerBoostII', 'crystal:0.9']);
  });

  it('a stored copy survives a reload: join validates it and the bind restores it', () => {
    const stored = captured.layout?.join([{ Chicken: { drop: 300, minutes: 10, stretches: 2 } }]);
    expect(stored).toEqual({ Chicken: { drop: 300, minutes: 10, stretches: 2 } });
    captured.spec?.onReady(stored ?? {}, 'p1');
    expect(drain.getHungerDrain('Chicken')).toEqual({ perMinute: 30, source: 'learned' });
    expect(captured.layout?.join([undefined])).toBeUndefined();
  });
});
