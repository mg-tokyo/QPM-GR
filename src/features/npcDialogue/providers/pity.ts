import type { PityKind } from '../../../catalogs/pityThresholds';
import { getPitySnapshot, isPityKindEnabled, pityCountedOutcomes } from '../../../store/pityTracker';
import { getMutationName, getPetSafe, getPlantSafe } from '../../../utils/game/catalogHelpers';
import { fillTemplate } from '../lineTemplate';
import { eggName, itemName, seedName } from '../slotNames';
import type { LineProvider, Voice } from '../types';
import { voiced } from './voiceText';

const RECENT_MS = 24 * 3600000;
// ratio >= 1 short-circuit avoids IEEE-754 drift where 0.5 + (1 - 0.8) * 2.5 = 0.9999999999999999.
export const pityUrgency = (ratio: number): number =>
  ratio >= 1 ? 1 : ratio < 0.8 ? 0.2 : 0.5 + (ratio - 0.8) * 2.5;

interface Closest { kind: PityKind; itemId: string; outcomeId: string; remaining: number; ratio: number }

function closest(nowMs: number): Closest | null {
  let best: Closest | null = null;
  // Recency comes from QPM's own counter; a game count with no pull QPM saw lately stays quiet.
  for (const o of pityCountedOutcomes(getPitySnapshot())) {
    if ((o.counter?.lastPullAt ?? 0) < nowMs - RECENT_MS || !isPityKindEnabled(o.kind)) continue;
    const ratio = (o.count + 1) / o.thresholdPulls;
    if (!best || ratio > best.ratio) {
      best = { kind: o.kind, itemId: o.itemId, outcomeId: o.outcomeId, remaining: Math.max(0, o.thresholdPulls - 1 - o.count), ratio };
    }
  }
  return best;
}

const sourceName = (c: Closest): string | null =>
  c.kind === 'egg' ? eggName(c.itemId) : c.kind === 'seed' ? seedName(c.itemId) : itemName(c.itemId);

function outcomeName(id: string): string {
  const pet = getPetSafe(id);
  if (pet?.name) return pet.name;
  const plant = getPlantSafe(id);
  if (plant?.name) return plant.name;
  return getMutationName(id);
}

export const pityProvider: LineProvider = {
  id: 'pity',
  themes: ['weatherShop'],
  relevance(nowMs) { const c = closest(nowMs); return c ? pityUrgency(c.ratio) : null; },
  line(voice: Voice, nowMs) {
    const c = closest(nowMs);
    return c
      ? fillTemplate(
          voiced('feature.npcDialogue.line.pity', voice, { remaining: c.remaining, outcome: outcomeName(c.outcomeId) }),
          [sourceName(c)],
        )
      : null;
  },
};
