import { isRecord } from '../../../utils/typeGuards';
import type { TileDataLike } from '../types';
import { RECT } from './tileArt';

interface MeshTile { texture: unknown; x: unknown; y: unknown; rotate: unknown }
interface MeshBuild { geometry?: { destroy?: (all?: boolean) => void } }
/** Game 2162's tile renderer (live 2026-11-22, `Ground > Tiles > <view>`, renderPipeId 'tileMesh'): a ViewContainer holding
 * {texture, x, y, rotate} tiles; prepareDraw builds `built` from `tiles` when it is null. No per-tile alpha. */
export interface TileMeshLike { tiles: MeshTile[]; built: MeshBuild | null; discardBuild(): void; prepareDraw(view: unknown): unknown }

export const isTileMesh = (n: unknown): n is TileMeshLike =>
  isRecord(n) && Array.isArray(n.tiles) && 'built' in n && typeof n.discardBuild === 'function' && typeof n.prepareDraw === 'function';

const { STRIDE } = RECT;
const num = (v: unknown): number => (typeof v === 'number' ? v : NaN);
const MAX_CACHED = 3;

/** The tiles in the rect layout RECT reads (u, v = the texture's atlas frame). A tile without a readable texture gets NaN
 * size and rotation, so checkTileLayout counts it bad instead of this adapter hiding the drift. */
export function meshRects(tiles: readonly unknown[]): { pb: Float32Array<ArrayBuffer>; labels: (string | null)[] } {
  const pb = new Float32Array(tiles.length * STRIDE);
  const labels: (string | null)[] = new Array<string | null>(tiles.length).fill(null);
  for (let i = 0; i < tiles.length; i++) {
    const o = i * STRIDE, t = tiles[i];
    const tex = isRecord(t) ? t.texture : null;
    const fr = isRecord(tex) ? tex.frame : null;
    if (isRecord(tex) && typeof tex.label === 'string') labels[i] = tex.label;
    pb[o] = isRecord(fr) ? num(fr.x) : NaN; pb[o + 1] = isRecord(fr) ? num(fr.y) : NaN;
    pb[o + RECT.X] = isRecord(t) ? num(t.x) : NaN; pb[o + RECT.Y] = isRecord(t) ? num(t.y) : NaN;
    pb[o + RECT.W] = isRecord(tex) ? num(tex.width) : NaN; pb[o + RECT.H] = isRecord(tex) ? num(tex.height) : NaN;
    pb[o + RECT.ROTATE] = isRecord(t) ? num(t.rotate) : NaN;
    pb[o + RECT.ALPHA] = 1;
  }
  return { pb, labels };
}

/** The tile mesh as TileDataLike. hideRects zeroes rect alphas and calls sync(), which shows the mesh without those tiles
 * (a filtered tile list and its own build, swapped in) until restoreRects syncs it back. Filtered builds are kept for the
 * next bake with the same hidden set; release() frees them. */
export function tileMeshData(mesh: TileMeshLike): TileDataLike {
  let src: MeshTile[] | null = null, len = -1, pb: Float32Array<ArrayBuffer> = new Float32Array(0), labels: (string | null)[] = [];
  let game: { tiles: MeshTile[]; built: MeshBuild | null } | null = null;
  let shownKey: string | null = null;
  const cache = new Map<string, { tiles: MeshTile[]; built: MeshBuild | null }>();
  const gameTiles = (): MeshTile[] => game?.tiles ?? mesh.tiles;
  const drop = (e: { built: MeshBuild | null }): void => { e.built?.geometry?.destroy?.(true); e.built = null; };

  function release(): void {
    for (const [k, e] of cache) if (k !== shownKey) { drop(e); cache.delete(k); }
  }
  function refresh(): void {
    const t = gameTiles();
    if (t === src && t.length === len) return;
    release();
    ({ pb, labels } = meshRects(t));
    src = t; len = t.length;
  }
  function unswap(): void {
    if (!game || shownKey === null) return;
    const e = cache.get(shownKey);
    if (e && mesh.tiles === e.tiles) e.built = mesh.built;
    mesh.tiles = game.tiles;
    mesh.built = game.built;
    game = null; shownKey = null;
  }

  return {
    get pointsBuf() { refresh(); return pb; },
    get labels() { refresh(); return labels; },
    rects_count: 0,
    sync() {
      refresh();
      const hidden = new Set<number>();
      let h = 2166136261;
      for (let i = 0, o = RECT.ALPHA; o < pb.length; i++, o += STRIDE) if (!(pb[o]! > 0)) { hidden.add(i); h = Math.imul(h ^ i, 16777619); }
      const key = hidden.size ? `${hidden.size}:${h >>> 0}` : null;
      if (key === shownKey) return;
      unswap();
      if (key === null) return;
      let e = cache.get(key);
      if (!e) {
        e = { tiles: gameTiles().filter((_, i) => !hidden.has(i)), built: null };
        cache.set(key, e);
        for (const [k, old] of cache) { if (cache.size <= MAX_CACHED) break; if (k !== key) { drop(old); cache.delete(k); } }
      }
      game = { tiles: mesh.tiles, built: mesh.built };
      mesh.tiles = e.tiles;
      mesh.built = e.built;
      shownKey = key;
    },
    release,
  };
}
