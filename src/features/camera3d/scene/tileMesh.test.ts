import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../sprite-v2/gameTextures', () => ({
  getKeysByFrame: () => new Map([['0,0', 'tile/Grass_A']]),
  getGameTexture: () => null,
}));

const { RECT, checkTileLayout, hideRects, restoreRects, scanTiles, skyStrip } = await import('./tileArt');
const { isTileMesh, meshRects, tileMeshData } = await import('./tileMesh');

/** A live-shaped 2162 tile (live 2026-11-22): {texture, x, y, rotate}, the texture's frame in its atlas page. */
const tile = (label: string, x: number, y: number, w = 256, h = 256, rotate = 0) =>
  ({ texture: { label, width: w, height: h, frame: { x: 2662, y: 2608, width: w, height: h } }, x, y, rotate });

class FakeMesh {
  tiles: ReturnType<typeof tile>[] = [];
  built: { geometry: { destroyed: boolean; destroy(): void } } | null = null;
  builds = 0;
  discardBuild(): void { this.built?.geometry.destroy(); this.built = null; }
  /** The game's prepareDraw: a build of the current tiles when there is none. */
  prepareDraw(): unknown {
    if (!this.built) { this.builds++; const g = { destroyed: false, destroy() { g.destroyed = true; } }; this.built = { geometry: g }; }
    return this.built;
  }
}

function liveMesh(): FakeMesh {
  const m = new FakeMesh();
  for (let i = 0; i < 30; i++) m.tiles.push(tile('tile/Grass_B', (i % 10) * 256, 2560 + Math.floor(i / 10) * 256));
  m.tiles.push(tile('tile/Sky', 0, 0, 768, 2560), tile('tile/StarsTile', 768, 0, 256, 2560));
  m.tiles.push(tile('tile/PineTree', 512, 3072, 385, 817, 12), tile('tile/Hedge_A', 256, 3072, 256, 341));
  return m;
}

describe('tile mesh (game 2162)', () => {
  it('isTileMesh: tiles, built, discardBuild and prepareDraw; not a CompositeTilemap or plain container', () => {
    expect(isTileMesh(new FakeMesh())).toBe(true);
    expect(isTileMesh({ tiles: [], discardBuild() { /* fake */ }, prepareDraw() { /* fake */ } })).toBe(false);
    expect(isTileMesh({ children: [{ pointsBuf: [] }] })).toBe(false);
  });

  it('meshRects: every tile becomes one rect in the layout RECT reads, with its atlas label', () => {
    const { pb, labels } = meshRects([tile('tile/PineTree', 512, 3072, 385, 817, 12)]);
    expect(pb.length).toBe(RECT.STRIDE);
    expect([pb[0], pb[1], pb[RECT.X], pb[RECT.Y], pb[RECT.W], pb[RECT.H], pb[RECT.ROTATE], pb[RECT.ALPHA]]).toEqual([2662, 2608, 512, 3072, 385, 817, 12, 1]);
    expect(labels).toEqual(['tile/PineTree']);
  });

  it('checkTileLayout keeps its verdict on the derived buffer: live tiles pass, unreadable tiles are drift', () => {
    expect(checkTileLayout(tileMeshData(liveMesh()).pointsBuf).verdict).toBe('ok');
    const broken = liveMesh();
    for (let i = 0; i < 3; i++) (broken.tiles as unknown[]).push({ tex: {}, x: 0, y: 0 });
    const r = checkTileLayout(tileMeshData(broken).pointsBuf);
    expect(r.bad).toBe(3);
    expect(r.verdict).toBe('drift');
    // Renamed size fields on every texture: no rect is a whole tile.
    const renamed = liveMesh();
    renamed.tiles = renamed.tiles.map((t) => ({ ...t, texture: { label: t.texture.label, frame: t.texture.frame, w: 256, h: 256 } })) as never;
    expect(checkTileLayout(tileMeshData(renamed).pointsBuf).verdict).toBe('drift');
  });

  it('scanTiles classifies by the tile labels, not the atlas frame (every live tile shares page coordinates here)', () => {
    const td = tileMeshData(liveMesh());
    const scan = scanTiles(td, null);
    expect(scan.sky.map((o) => o / RECT.STRIDE)).toEqual([30, 31]);
    expect(scan.standing.map((o) => o / RECT.STRIDE)).toEqual([32, 33]);
    expect(scan.keyAt.get(32 * RECT.STRIDE)).toBe('tile/PineTree');
    expect(skyStrip(scan.pb, scan.sky, Infinity)).toEqual({ x0: 0, y0: 0, w: 768, h: 2560 });
    // Same tiles: the same buffer, so scans and the floor's buffer signature are reused.
    expect(td.pointsBuf).toBe(scan.pb);
    expect(scanTiles(td, scan)).toBe(scan);
  });

  it('hideRects shows the mesh without those tiles; restoreRects gives the game its own tiles and build back', () => {
    const m = liveMesh();
    const gameTiles = m.tiles;
    m.prepareDraw();
    const gameBuilt = m.built;
    const td = tileMeshData(m);
    const offs = scanTiles(td, null).standing;
    const saved = hideRects(td, offs);
    expect(m.tiles).not.toBe(gameTiles);
    expect(m.tiles.map((t) => t.texture.label)).not.toContain('tile/PineTree');
    expect(m.tiles.length).toBe(gameTiles.length - 2);
    expect(m.built).toBeNull();
    m.prepareDraw();
    const filtered = m.built;
    restoreRects(td, offs, saved);
    expect(m.tiles).toBe(gameTiles);
    expect(m.built).toBe(gameBuilt);
    expect(Array.from(td.pointsBuf).filter((_, i) => i % RECT.STRIDE === RECT.ALPHA).every((a) => a === 1)).toBe(true);
    // The next bake with the same hidden set reuses the filtered build: no rebuild of the whole map per bake.
    const builds = m.builds;
    const again = hideRects(td, offs);
    expect(m.built).toBe(filtered);
    m.prepareDraw();
    expect(m.builds).toBe(builds);
    restoreRects(td, offs, again);
    // release() frees kept builds, never the game's.
    td.release?.();
    expect(filtered?.geometry.destroyed).toBe(true);
    expect(gameBuilt?.geometry.destroyed).toBe(false);
  });

  it('a different hidden set swaps straight to its own filtered tiles', () => {
    const m = liveMesh();
    const gameTiles = m.tiles;
    const td = tileMeshData(m);
    const scan = scanTiles(td, null);
    const a = hideRects(td, scan.standing);
    const b = hideRects(td, scan.sky);
    expect(m.tiles.length).toBe(gameTiles.length - 4);
    restoreRects(td, scan.sky, b);
    expect(m.tiles.length).toBe(gameTiles.length - 2);
    restoreRects(td, scan.standing, a);
    expect(m.tiles).toBe(gameTiles);
  });

  it('a tile added by the game gives a new buffer (the floor repaints on a replaced buffer)', () => {
    const m = liveMesh();
    const td = tileMeshData(m);
    const before = td.pointsBuf;
    m.tiles.push(tile('tile/Dirt_A', 0, 4096));
    expect(td.pointsBuf).not.toBe(before);
    expect(td.pointsBuf.length).toBe(before.length + RECT.STRIDE);
  });
});
