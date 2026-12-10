import { t } from '../../i18n';
import { formatCoins } from '../../utils/formatters';
import type { BubbleLine } from './types';

export const coinsText = (amount: number): string => t('feature.npcDialogue.coinAmount', { amount: formatCoins(amount) });

const tidy = (s: string): string => s.replace(/[ \t]{2,}/g, ' ').replace(/\s+([.,!?])/g, '$1').trim();

// Game 2375's bubble list copies only message/color/saidAtMs/textScale/pose for NPC lines and drops `tags`
// (live `avatarBubblesAtom.read`), so a `<N/>` marker would show as raw text. Every slot is filled with words.
// A slot with no name (catalog not ready, unknown id) silences the whole line rather than showing an id.
export function fillTemplate(template: string, slots: readonly (string | null)[]): BubbleLine | null {
  let missing = false;
  const message = template.replace(/<(\d+)\/>/g, (_m, raw: string) => {
    const slot = slots[Number(raw)];
    if (typeof slot !== 'string' || slot === '') { missing = true; return ''; }
    return slot;
  });
  return missing ? null : { message: tidy(message) };
}
