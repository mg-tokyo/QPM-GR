// One rate line under a Celestial tile's name, parented to the tile so it moves, scrolls and goes with it.
import { walkScene } from '../../core/pixiScene';
import { isRecord } from '../../utils/typeGuards';
import { destroyArtSprite, findSpriteKit, makeArtSprite, paint, setArt, type ArtSprite, type SpriteKit } from '../multiStorage/chromeArt';
import type { PixiNode } from '../multiStorage/gameHooks';
import { tileItemId } from './text';

const SHELF_LABEL = 'ShopShelfLabel';
const SPRITE_LABEL = 'QpmShopRate';
const SCAN_LIMIT = 6000;
const GAP_PX = 1;
const MIN_FONT_PX = 9;
// Three quarters of the name's size reads as a caption: 16 → 12 on in-stock tiles, 11 → 9 on sold-out ones.
const SIZE_RATIO = 0.75;
const TEXT_ALPHA = 0.7;

interface NameStyle { family: string; size: number; rgb: string }
interface Line { sprite: ArtSprite; painted: string }

export interface ShopRateView { root: PixiNode; textFor: (itemId: string) => string | null }

export interface ShopRateLabels {
  /** Draws each open view's lines and drops the rest; `unbuilt` counts views with no grid tiles yet. */
  sync(views: readonly ShopRateView[]): { unbuilt: number; shown: number };
  dispose(): void;
  describe(): Array<{ itemId: string | null; text: string; visible: boolean }>;
}

function nameStyleOf(shelf: PixiNode): { text: PixiNode; style: NameStyle } | null {
  for (const child of shelf.children) {
    const rec = child as unknown as Record<string, unknown>;
    const style = rec.style;
    if (typeof rec.text !== 'string' || !isRecord(style)) continue;
    const size = typeof style.fontSize === 'number' ? style.fontSize : null;
    const family = typeof style.fontFamily === 'string' ? style.fontFamily : null;
    if (size === null || family === null) continue;
    const fill = typeof style.fill === 'number' ? style.fill : 0xffffff;
    const rgb = `${(fill >> 16) & 255}, ${(fill >> 8) & 255}, ${fill & 255}`;
    return { text: child, style: { family, size, rgb } };
  }
  return null;
}

function paintLine(text: string, style: NameStyle): { canvas: HTMLCanvasElement; width: number; height: number } | null {
  const size = Math.max(MIN_FONT_PX, Math.round(style.size * SIZE_RATIO));
  const font = `700 ${size}px ${style.family}`;
  const measure = document.createElement('canvas').getContext('2d');
  if (!measure) return null;
  measure.font = font;
  const width = Math.ceil(measure.measureText(text).width) + 2;
  const height = size + 4;
  const canvas = paint(width, height, (ctx) => {
    ctx.font = font;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = `rgba(${style.rgb}, ${TEXT_ALPHA})`;
    ctx.fillText(text, 1, height / 2);
  });
  return canvas ? { canvas, width, height } : null;
}

function findTiles(root: PixiNode): PixiNode[] {
  const tiles: PixiNode[] = [];
  walkScene(root, (node) => {
    if (tileItemId(node.label) !== null) tiles.push(node as unknown as PixiNode);
  }, { maxNodes: SCAN_LIMIT });
  return tiles;
}

export function createShopRateLabels(): ShopRateLabels {
  let kit: SpriteKit | null = null;
  const lines = new Map<PixiNode, Line>();

  const drop = (tile: PixiNode, line: Line): void => {
    lines.delete(tile);
    try { if (kit) destroyArtSprite(kit, line.sprite); } catch { /* went with the tile */ }
  };

  const place = (tile: PixiNode, text: string): boolean => {
    const shelf = tile.children.find((c) => c.label === SHELF_LABEL);
    const name = shelf ? nameStyleOf(shelf) : null;
    if (!kit || !shelf || !name) return false;
    let line = lines.get(tile);
    if (!line) {
      const sprite = makeArtSprite(kit, SPRITE_LABEL, 'default', 0);
      sprite.eventMode = 'none';
      tile.addChild(sprite);
      line = { sprite, painted: '' };
      lines.set(tile, line);
    }
    const key = `${text}|${name.style.size}|${name.style.rgb}`;
    if (key !== line.painted) {
      const art = paintLine(text, name.style);
      if (!art || !setArt(kit, line.sprite, art.canvas, art.width, art.height)) return false;
      line.painted = key;
    }
    const nameNode = name.text as unknown as { x: number; y: number; height: number; anchor?: { y: number } };
    // The game centres the name on its position (anchor 0.5, live 2026-11-23); its bottom is below y by (1 - anchor) × height.
    const nameBottom = nameNode.y + nameNode.height * (1 - (nameNode.anchor?.y ?? 0));
    line.sprite.position.set(
      Math.round(shelf.x + nameNode.x - line.sprite.width / 2),
      Math.round(shelf.y + nameBottom + GAP_PX),
    );
    line.sprite.visible = true;
    return true;
  };

  const sync = (views: readonly ShopRateView[]): { unbuilt: number; shown: number } => {
    const seen = new Set<PixiNode>();
    let shown = 0;
    let unbuilt = 0;
    for (const { root, textFor } of views) {
      const tiles = findTiles(root);
      if (tiles.length === 0) unbuilt++;
      for (const tile of tiles) {
        seen.add(tile);
        const itemId = tileItemId(tile.label);
        const text = itemId ? textFor(itemId) : null;
        const line = lines.get(tile);
        if (text === null) { if (line) drop(tile, line); continue; }
        kit ??= findSpriteKit([tile]);
        if (place(tile, text)) shown++;
        else if (line) line.sprite.visible = false;
      }
    }
    // Tiles a restock replaced, and every tile of a view that closed.
    for (const [tile, line] of [...lines]) if (!seen.has(tile) || line.sprite.destroyed) drop(tile, line);
    return { unbuilt, shown };
  };

  const dispose = (): void => {
    for (const [tile, line] of [...lines]) drop(tile, line);
  };

  const describe = (): Array<{ itemId: string | null; text: string; visible: boolean }> =>
    [...lines].map(([tile, line]) => ({
      itemId: tileItemId(tile.label),
      text: line.painted.split('|')[0] ?? '',
      visible: line.sprite.visible && !line.sprite.destroyed,
    }));

  return { sync, dispose, describe };
}
