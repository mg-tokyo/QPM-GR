import { storagePanelLook, toolLook } from '../../features/input/keybinds';
import { myItemLook } from '../../features/input/selectItem';
import { getAnySpriteDataUrl } from '../../sprite-v2/compat';
import { letterBox } from '../alertCentre/rowCard';
import { createIconBox } from '../shop/restockAlerts/cardShell';

export const ROW_CSS = 'display:flex;align-items:center;gap:8px;min-height:32px;';
export const NAME_CSS = 'flex:1;min-width:0;font-size:12px;font-weight:600;color:var(--qpm-text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
export const NOTE_CSS = 'font-size:var(--qpm-font-caption);color:var(--qpm-text-muted);line-height:1.4;';

export interface Look { name: string; spriteKey: string | null }

// MoveItem item ids per itemType (bagRoom.ts inventoryItemId): seed species, decor id, tool id.
export function itemLook(itemType: string, itemId: string): Look {
  switch (itemType) {
    case 'Seed': return myItemLook({ kind: 'seed', id: itemId });
    case 'Decor': return myItemLook({ kind: 'decor', id: itemId });
    case 'Tool': return toolLook(itemId);
    default: return { name: itemId, spriteKey: null };
  }
}

export const storageName = (storageId: string): string => storagePanelLook(storageId)?.name ?? storageId;

export function smallIcon(spriteKey: string | null, name: string): HTMLElement {
  const url = getAnySpriteDataUrl(spriteKey);
  if (url) return createIconBox(url, '', 'sm');
  const box = letterBox(name);
  box.classList.add('qpm-alert-card__icon--sm');
  return box;
}
