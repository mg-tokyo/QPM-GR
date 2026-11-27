// GRD-9 run loop (spec §3): pull the shortfall from storage, then one awaited Wish per seed;
// Stop is checked before every send and unthrown pulled seeds go back at the end (PD1).

import type { RoomActionVerdict } from '../../websocket/sendOutcome';
import type { DisposalStep } from './plan';

export interface DisposalRunDeps {
  wish(species: string): Promise<RoomActionVerdict>;
  take(species: string, storageId: string, quantity: number): Promise<RoomActionVerdict>;
  put(species: string, storageId: string, quantity: number): Promise<RoomActionVerdict>;
  bagCount(species: string): number;
  /** True as soon as `check` holds, false once `ms` passed without it. */
  waitFor(check: () => boolean, ms: number): Promise<boolean>;
  sleep(ms: number): Promise<void>;
  shouldStop(): boolean;
  onProgress(progress: DisposalProgress): void;
}

export interface DisposalProgress {
  readonly done: number;
  readonly total: number;
  readonly species: string;
}

/** `stopped`: the player's Stop; `refused`: a definite server no; `unconfirmed`: no reply and no count change. */
export type DisposalEnd = 'done' | 'stopped' | 'refused' | 'unconfirmed' | 'notSent';

export interface DisposalPutBack {
  readonly species: string;
  readonly storageId: string;
  readonly quantity: number;
  readonly outcome: RoomActionVerdict['outcome'];
}

export interface DisposalResult {
  readonly thrown: number;
  readonly total: number;
  readonly bySpecies: Readonly<Record<string, number>>;
  readonly end: DisposalEnd;
  /** The species and code behind a non-`done` end. */
  readonly species?: string;
  readonly code?: string;
  readonly putBack: readonly DisposalPutBack[];
}

export const DISPOSAL_CONFIRM_MS = 3_000;
export const DISPOSAL_RETRY_MS = 1_000;
export const DISPOSAL_MAX_RETRIES = 5;

type Failure = { end: Exclude<DisposalEnd, 'done'>; code?: string };

const failure = (end: Failure['end'], code: string | undefined): Failure =>
  (code === undefined ? { end } : { end, code });

export async function runDisposal(steps: readonly DisposalStep[], deps: DisposalRunDeps): Promise<DisposalResult> {
  const total = steps.reduce((sum, s) => sum + s.amount, 0);
  const bySpecies: Record<string, number> = {};
  const leftovers: { species: string; storageId: string; quantity: number }[] = [];
  let thrown = 0;
  let stop: (Failure & { species: string }) | null = null;

  // A not-sent / not-applied send changed nothing, so the same send is safe again.
  async function withRetry(send: () => Promise<RoomActionVerdict>, stoppable: boolean): Promise<RoomActionVerdict | 'stopped'> {
    let verdict = await send();
    for (let tries = 0; verdict.outcome === 'notSent' && tries < DISPOSAL_MAX_RETRIES; tries++) {
      await deps.sleep(DISPOSAL_RETRY_MS);
      if (stoppable && deps.shouldStop()) return 'stopped';
      verdict = await send();
    }
    return verdict;
  }

  async function pull(step: DisposalStep): Promise<number | Failure> {
    const storageId = step.storageId;
    if (step.pull <= 0 || !storageId) return 0;
    const before = deps.bagCount(step.species);
    const verdict = await withRetry(() => deps.take(step.species, storageId, step.pull), true);
    if (verdict === 'stopped') return { end: 'stopped' };
    if (verdict.outcome === 'refused' || verdict.outcome === 'notSent') return failure(verdict.outcome, verdict.code);
    const arrived = await deps.waitFor(() => deps.bagCount(step.species) >= before + step.pull, DISPOSAL_CONFIRM_MS);
    if (verdict.outcome === 'ok') return step.pull;
    const seen = Math.min(step.pull, Math.max(0, deps.bagCount(step.species) - before));
    return arrived || seen > 0 ? seen : failure('unconfirmed', verdict.code);
  }

  async function throwSeeds(step: DisposalStep, count: number): Promise<{ thrown: number; fail: Failure | null }> {
    let done = 0;
    // Expected bag after each throw; lagging patches can only make the live count read high, never low.
    const baseline = deps.bagCount(step.species);
    while (done < count) {
      if (deps.shouldStop()) return { thrown: done, fail: { end: 'stopped' } };
      const verdict = await withRetry(() => deps.wish(step.species), true);
      if (verdict === 'stopped') return { thrown: done, fail: { end: 'stopped' } };
      if (verdict.outcome === 'refused' || verdict.outcome === 'notSent') {
        return { thrown: done, fail: failure(verdict.outcome, verdict.code) };
      }
      if (verdict.outcome === 'unknown') {
        const expected = baseline - done - 1;
        const dropped = await deps.waitFor(() => deps.bagCount(step.species) <= expected, DISPOSAL_CONFIRM_MS);
        if (!dropped) return { thrown: done, fail: failure('unconfirmed', verdict.code) };
      }
      done++;
      thrown++;
      deps.onProgress({ done: thrown, total, species: step.species });
    }
    return { thrown: done, fail: null };
  }

  for (const step of steps) {
    if (deps.shouldStop()) { stop = { end: 'stopped', species: step.species }; break; }
    const before = deps.bagCount(step.species);
    const pulled = await pull(step);
    if (typeof pulled !== 'number') { stop = { ...pulled, species: step.species }; break; }
    const count = step.pull > 0 ? Math.min(step.amount, before + pulled) : step.amount;
    const result = await throwSeeds(step, count);
    if (result.thrown > 0) bySpecies[step.species] = result.thrown;
    if (step.storageId && pulled > result.thrown) {
      leftovers.push({ species: step.species, storageId: step.storageId, quantity: pulled - result.thrown });
    }
    if (result.fail) { stop = { ...result.fail, species: step.species }; break; }
  }

  const putBack: DisposalPutBack[] = [];
  for (const left of leftovers) {
    const verdict = await withRetry(() => deps.put(left.species, left.storageId, left.quantity), false);
    putBack.push({ ...left, outcome: verdict === 'stopped' ? 'notSent' : verdict.outcome });
  }

  const base = { thrown, total, bySpecies, putBack };
  if (!stop) return { ...base, end: 'done' };
  return stop.code === undefined
    ? { ...base, end: stop.end, species: stop.species }
    : { ...base, end: stop.end, species: stop.species, code: stop.code };
}
