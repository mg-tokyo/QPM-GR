// Hunger drain per species from the player's own active pets (PET-1 spec §3 "Drain learner").
// A stretch is a run where hunger only fell; its rate is measured between the first reading and the
// last real drop, so a pet resting at 0 adds no minutes.

export const MIN_STRETCH_MS = 2 * 60_000;
export const CHUNK_MS = 10 * 60_000;
export const MAX_TOTAL_MINUTES = 600;
export const MIN_LEARNED_MINUTES = 5;

export interface DrainReading {
  petId: string;
  species: string;
  value: number;
  /** Why the drain may be slowed (Hunger Boost, crystal, ridden); null = clean. Non-null stretches are kept aside. */
  modifier: string | null;
}

export interface OpenStretch {
  species: string;
  modifier: string | null;
  startAt: number;
  startValue: number;
  lastAt: number;
  lastValue: number;
}

export interface DrainSample {
  species: string;
  modifier: string | null;
  drop: number;
  minutes: number;
}

export type DrainLearnerState = Map<string, OpenStretch>;

export interface SpeciesDrain {
  drop: number;
  minutes: number;
  stretches: number;
}

export type DrainTotals = Record<string, SpeciesDrain>;

function open(r: DrainReading, now: number): OpenStretch {
  return { species: r.species, modifier: r.modifier, startAt: now, startValue: r.value, lastAt: now, lastValue: r.value };
}

function close(s: OpenStretch, out: DrainSample[]): void {
  const ms = s.lastAt - s.startAt;
  const drop = s.startValue - s.lastValue;
  if (ms < MIN_STRETCH_MS || !(drop > 0)) return;
  out.push({ species: s.species, modifier: s.modifier, drop, minutes: ms / 60_000 });
}

/** One snapshot of the active pets; returns the finished stretches. Pets missing from the snapshot close theirs. */
export function stepDrainLearner(state: DrainLearnerState, readings: readonly DrainReading[], now: number): DrainSample[] {
  const out: DrainSample[] = [];
  const seen = new Set<string>();
  for (const r of readings) {
    if (!Number.isFinite(r.value)) continue;
    seen.add(r.petId);
    const s = state.get(r.petId);
    if (!s || s.species !== r.species || s.modifier !== r.modifier || r.value > s.lastValue) {
      if (s) close(s, out);
      state.set(r.petId, open(r, now));
      continue;
    }
    if (r.value === s.lastValue) continue;
    s.lastAt = now;
    s.lastValue = r.value;
    if (s.lastAt - s.startAt >= CHUNK_MS) {
      close(s, out);
      state.set(r.petId, open(r, now));
    }
  }
  for (const [petId, s] of [...state]) {
    if (seen.has(petId)) continue;
    close(s, out);
    state.delete(petId);
  }
  return out;
}

/** Closes every open stretch (stop, account change). */
export function flushDrainLearner(state: DrainLearnerState): DrainSample[] {
  const out: DrainSample[] = [];
  for (const s of state.values()) close(s, out);
  state.clear();
  return out;
}

/** Adds a clean sample; past MAX_TOTAL_MINUTES older minutes are scaled down so recent play weighs more. */
export function addSample(totals: DrainTotals, s: DrainSample): DrainTotals {
  const prev = totals[s.species] ?? { drop: 0, minutes: 0, stretches: 0 };
  let drop = prev.drop + s.drop;
  let minutes = prev.minutes + s.minutes;
  if (minutes > MAX_TOTAL_MINUTES) {
    drop *= MAX_TOTAL_MINUTES / minutes;
    minutes = MAX_TOTAL_MINUTES;
  }
  return { ...totals, [s.species]: { drop, minutes, stretches: prev.stretches + 1 } };
}

export function learnedPerMinute(entry: SpeciesDrain | undefined): number | null {
  if (!entry || entry.minutes < MIN_LEARNED_MINUTES || !(entry.drop > 0)) return null;
  return entry.drop / entry.minutes;
}

const finiteNonNegative = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;

export function normalizeTotals(raw: unknown): DrainTotals {
  const out: DrainTotals = {};
  if (typeof raw !== 'object' || raw === null) return out;
  for (const [species, v] of Object.entries(raw)) {
    if (typeof v !== 'object' || v === null) continue;
    const { drop, minutes, stretches } = v as Record<string, unknown>;
    if (finiteNonNegative(drop) && finiteNonNegative(minutes) && finiteNonNegative(stretches)) out[species] = { drop, minutes, stretches };
  }
  return out;
}

function better(b: SpeciesDrain, a: SpeciesDrain | undefined): boolean {
  if (!a) return true;
  return b.minutes > a.minutes || (b.minutes === a.minutes && b.stretches > a.stretches);
}

/** Two copies of one account (web / Discord): per species the copy with more minutes wins. Returns `a` when `b` adds nothing. */
export function mergeDrainTotals(a: DrainTotals, b: DrainTotals): DrainTotals {
  let out = a;
  for (const [species, entry] of Object.entries(b)) {
    if (!better(entry, out[species])) continue;
    if (out === a) out = { ...a };
    out[species] = entry;
  }
  return out;
}
