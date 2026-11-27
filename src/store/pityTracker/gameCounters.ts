// The game's own Bad Luck Protection counters (`myData.pityCounters`, own slot only).
// Live shape 2026-11-23: growSlot.<species>.{growthMutation,species}.<id>,
// egg.<egg>.{growthMutation,species}.<id>, capsule.<capsule>.<id> — each value is misses since the last hit.

import {
  estimatePityCount,
  getPityOutcomes,
  parsePityCounterKey,
  pityCounterKey,
  type PityKind,
  type PityOutcome,
} from '../../catalogs/pityThresholds';
import { asCount, asRecord, ctx, publishPityRow, type PityCounter, type PityTrackerState } from './state';

export interface GamePityCounts {
  /** QPM counter key (`kind:item:outcome`) → the game's count. */
  counts: Record<string, number>;
  /** Paths the parser did not recognise (dotted), for drift. */
  unknownKeys: string[];
}

const ROLL_GROUPS = new Set(['growthMutation', 'species']);

function readGrouped(kind: PityKind, raw: unknown, path: string, out: GamePityCounts): void {
  const items = asRecord(raw);
  if (!items) { out.unknownKeys.push(path); return; }
  for (const [itemId, groupsRaw] of Object.entries(items)) {
    const groups = asRecord(groupsRaw);
    if (!groups) { out.unknownKeys.push(`${path}.${itemId}`); continue; }
    for (const [group, valuesRaw] of Object.entries(groups)) {
      const values = ROLL_GROUPS.has(group) ? asRecord(valuesRaw) : null;
      if (!values) { out.unknownKeys.push(`${path}.${itemId}.${group}`); continue; }
      readValues(kind, itemId, values, `${path}.${itemId}.${group}`, out);
    }
  }
}

function readValues(kind: PityKind, itemId: string, values: Record<string, unknown>, path: string, out: GamePityCounts): void {
  for (const [outcomeId, value] of Object.entries(values)) {
    const n = asCount(value);
    if (n === null) out.unknownKeys.push(`${path}.${outcomeId}`);
    else out.counts[pityCounterKey(kind, itemId, outcomeId)] = n;
  }
}

/** Pure. `null` when the slot carries no `pityCounters` (older builds strip it). */
export function parseGamePityCounters(raw: unknown): GamePityCounts | null {
  const root = asRecord(raw);
  if (!root) return null;
  const out: GamePityCounts = { counts: {}, unknownKeys: [] };
  for (const [section, value] of Object.entries(root)) {
    if (section === 'growSlot') readGrouped('seed', value, section, out);
    else if (section === 'egg') readGrouped('egg', value, section, out);
    else if (section === 'capsule') {
      const capsules = asRecord(value);
      if (!capsules) { out.unknownKeys.push(section); continue; }
      for (const [capsuleId, valuesRaw] of Object.entries(capsules)) {
        const values = asRecord(valuesRaw);
        if (values) readValues('capsule', capsuleId, values, `${section}.${capsuleId}`, out);
        else out.unknownKeys.push(`${section}.${capsuleId}`);
      }
    } else out.unknownKeys.push(section);
  }
  return out;
}

export function sameGamePityCounts(a: GamePityCounts | null, b: GamePityCounts | null): boolean {
  if (a === b) return true;
  if (!a || !b || a.unknownKeys.length !== b.unknownKeys.length) return false;
  const keys = Object.keys(a.counts);
  if (keys.length !== Object.keys(b.counts).length) return false;
  return keys.every((k) => a.counts[k] === b.counts[k]);
}

/** Game keys QPM has no outcome for (catalog-dependent, so debug only). */
export function unmatchedGamePityKeys(game: GamePityCounts): string[] {
  return Object.keys(game.counts).filter((key) => {
    const parsed = parsePityCounterKey(key);
    if (!parsed) return true;
    return !getPityOutcomes({ kind: parsed.kind, id: parsed.itemId }).some((o) => o.outcomeId === parsed.outcomeId);
  });
}

/** Takes this `myData`'s counters into memory; true when what consumers see changed. */
export function applyGamePityCounters(raw: unknown): boolean {
  if (raw === ctx.gameRaw) return false;
  ctx.gameRaw = raw;
  const next = parseGamePityCounters(raw);
  if (sameGamePityCounts(ctx.game, next)) return false;
  const size = (g: GamePityCounts | null): number => (g ? Object.keys(g.counts).length : -1);
  const sizeChanged = size(ctx.game) !== size(next);
  ctx.game = next;
  if (sizeChanged) publishPityRow();
  return true;
}

export function getGamePityCounts(): GamePityCounts | null {
  return ctx.game;
}

export function getPitySource(): 'game' | 'observed' {
  return ctx.game && Object.keys(ctx.game.counts).length > 0 ? 'game' : 'observed';
}

/** The game's count when it sends one for `key`, else QPM's estimate from its own counter; null when neither exists. */
export function pityCountFor(
  state: PityTrackerState, key: string, thresholdPulls: number, game: GamePityCounts | null = ctx.game,
): number | null {
  const exact = game?.counts[key];
  if (exact !== undefined) return exact;
  const counter = state.counters[key];
  return counter ? estimatePityCount(counter, thresholdPulls, state.account?.createdAt ?? null) : null;
}

export interface PityCountedOutcome {
  key: string;
  kind: PityKind;
  itemId: string;
  outcomeId: string;
  thresholdPulls: number;
  /** `pityCountFor`: the game's count, else QPM's estimate. */
  count: number;
  counter: PityCounter | null;
  fromGame: boolean;
}

/** Every outcome with a count: all the game sends, plus QPM-observed ones it omits. Keys with no catalog outcome are skipped. */
export function pityCountedOutcomes(state: PityTrackerState, game: GamePityCounts | null = ctx.game): PityCountedOutcome[] {
  const keys = new Set(game ? Object.keys(game.counts) : []);
  for (const [key, counter] of Object.entries(state.counters)) if (counter.totalPulls > 0) keys.add(key);
  const outcomesByItem = new Map<string, PityOutcome[]>();
  const out: PityCountedOutcome[] = [];
  for (const key of keys) {
    const parsed = parsePityCounterKey(key);
    if (!parsed) continue;
    const itemKey = `${parsed.kind}:${parsed.itemId}`;
    let outcomes = outcomesByItem.get(itemKey);
    if (!outcomes) {
      outcomes = getPityOutcomes({ kind: parsed.kind, id: parsed.itemId });
      outcomesByItem.set(itemKey, outcomes);
    }
    const outcome = outcomes.find((o) => o.outcomeId === parsed.outcomeId);
    if (!outcome || outcome.thresholdPulls <= 0) continue;
    const count = pityCountFor(state, key, outcome.thresholdPulls, game);
    if (count === null) continue;
    out.push({
      key,
      ...parsed,
      thresholdPulls: outcome.thresholdPulls,
      count,
      counter: state.counters[key] ?? null,
      fromGame: game?.counts[key] !== undefined,
    });
  }
  return out;
}
