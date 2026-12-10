import { getRiddenPetId } from '../../../store/mountState';
import { onActivePetInfos, type ActivePetInfo } from '../../../store/pets';
import { createPlayerScoped, type PlayerScopedHandle, type PlayerScopedLayout } from '../../../store/playerScoped';
import { getAbilityFamilyKey } from '../compare';
import { getCrystalHungerMultiplier } from '../data/petAbilities';
import { getHungerCapForSpecies } from '../data/petHungerCaps';
import { getHungerDepletionRate } from '../data/petHungerDepletion';
import {
  addSample,
  flushDrainLearner,
  learnedPerMinute,
  mergeDrainTotals,
  normalizeTotals,
  stepDrainLearner,
  type DrainLearnerState,
  type DrainReading,
  type DrainSample,
  type DrainTotals,
  type OpenStretch,
  type SpeciesDrain,
} from './learner';

export type { DrainTotals, SpeciesDrain } from './learner';

const STORAGE_KEY = 'qpm.hungerDrain.v1';
const HUNGER_BOOST_FAMILY = 'hungerboost';
const ASIDE_LIMIT = 40;

export type HungerDrainSource = 'learned' | 'wiki';

export interface HungerDrain {
  perMinute: number;   // hunger points per minute
  source: HungerDrainSource;
}

const learner: DrainLearnerState = new Map();
let totals: DrainTotals = {};
let aside: DrainSample[] = [];
let handle: PlayerScopedHandle<DrainTotals> | null = null;
let stopPets: (() => void) | null = null;

const layout: PlayerScopedLayout<DrainTotals> = {
  parts: [STORAGE_KEY],
  join: ([raw]) => (raw === undefined ? undefined : normalizeTotals(raw)),
  split: (value) => [value],
};

/** Team-wide reasons the drain may be slowed; the ridden pet adds its own. */
function teamModifiers(infos: readonly ActivePetInfo[]): string[] {
  const out: string[] = [];
  for (const p of infos) {
    for (const id of p.abilities) if (getAbilityFamilyKey(id) === HUNGER_BOOST_FAMILY) out.push(`boost:${id}`);
  }
  const crystal = getCrystalHungerMultiplier();
  if (crystal === null) out.push('crystal:unread');
  else if (crystal !== 1) out.push(`crystal:${crystal}`);
  return out.sort();
}

function toReadings(infos: readonly ActivePetInfo[]): DrainReading[] {
  const team = teamModifiers(infos);
  const ridden = getRiddenPetId();
  const out: DrainReading[] = [];
  for (const p of infos) {
    if (!p.petId || !p.species || p.hungerValue == null) continue;
    const mods = ridden !== null && (ridden === p.petId || ridden === p.slotId) ? [...team, 'ridden'] : team;
    out.push({ petId: p.petId, species: p.species, value: p.hungerValue, modifier: mods.length > 0 ? mods.join('+') : null });
  }
  return out;
}

function credit(samples: readonly DrainSample[]): void {
  let changed = false;
  for (const s of samples) {
    if (s.modifier === null) {
      totals = addSample(totals, s);
      changed = true;
    } else {
      aside.push(s);
    }
  }
  if (aside.length > ASIDE_LIMIT) aside = aside.slice(-ASIDE_LIMIT);
  if (changed) handle?.write(totals);
}

function onPets(infos: ActivePetInfo[]): void {
  credit(stepDrainLearner(learner, toReadings(infos), Date.now()));
}

function wikiPerMinute(species: string): number | null {
  const cap = getHungerCapForSpecies(species);
  return cap != null && cap > 0 ? getHungerDepletionRate(species, cap) : null;
}

/** Learned rate once it has enough clean minutes, else the wiki table; null = unknown. */
export function getHungerDrain(species: string): HungerDrain | null {
  const learned = learnedPerMinute(totals[species]);
  if (learned !== null) return { perMinute: learned, source: 'learned' };
  const wiki = wikiPerMinute(species);
  return wiki !== null ? { perMinute: wiki, source: 'wiki' } : null;
}

export function startHungerDrain(): void {
  if (handle) return;
  const fallback: DrainTotals = {};
  handle = createPlayerScoped<DrainTotals>({
    baseKey: STORAGE_KEY,
    fallback,
    merge: mergeDrainTotals,
    onReady: (value) => { totals = value === fallback ? {} : value; },
    // Open stretches belong to the account that was bound while they ran.
    flush: () => credit(flushDrainLearner(learner)),
  }, layout);
  handle.start();
  stopPets = onActivePetInfos(onPets, true);
}

export function stopHungerDrain(): void {
  stopPets?.();
  stopPets = null;
  credit(flushDrainLearner(learner));
  handle?.stop();
  handle = null;
  totals = {};
  aside = [];
}

export interface HungerDrainSnapshot {
  started: boolean;
  species: Array<{ species: string; learned: SpeciesDrain | null; learnedPerMinute: number | null; wikiPerMinute: number | null; used: HungerDrain | null }>;
  open: Array<OpenStretch & { petId: string }>;
  aside: DrainSample[];
}

export function getHungerDrainSnapshot(): HungerDrainSnapshot {
  const names = new Set<string>([...Object.keys(totals), ...[...learner.values()].map((s) => s.species)]);
  return {
    started: handle !== null,
    species: [...names].sort().map((species) => ({
      species,
      learned: totals[species] ?? null,
      learnedPerMinute: learnedPerMinute(totals[species]),
      wikiPerMinute: wikiPerMinute(species),
      used: getHungerDrain(species),
    })),
    open: [...learner].map(([petId, s]) => ({ petId, ...s })),
    aside: [...aside],
  };
}
