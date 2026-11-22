import { readSync } from '../../core/gameState';
import { getPixiRefs } from '../../core/pixiCapture';
import { findStageLayer } from '../../core/pixiScene';
import { getCtors } from '../../sprite-v2/utils';
import { getEngineSystem } from '../../utils/quinoaEngine';
import { isRecord } from '../../utils/typeGuards';
import { checkDepthKeys, depthSamples } from './math/depth';
import { checkTileLayout } from './scene/tileArt';
import { isTileMesh, tileMeshData } from './scene/tileMesh';
import type { Caps, DirectionalInputLike, EngineSystems, Node3, PixiClasses, RendererLike, SceneRefs, TileDataLike } from './types';

export type CapsResult = { ok: true; caps: Caps } | { ok: false; missing: string[]; ready: boolean };

export function ownerOf(ctor: unknown, key: string): unknown {
  for (let c: unknown = ctor; typeof c === 'function'; c = Object.getPrototypeOf(c)) {
    const proto = (c as { prototype?: object }).prototype;
    if (proto && Object.prototype.hasOwnProperty.call(proto, key)) return c;
  }
  return null;
}

const childByLabel = (n: unknown, label: string): Node3 | null => {
  if (!isRecord(n) || !Array.isArray(n.children)) return null;
  return (n.children as Node3[]).find((c) => c.label === label) ?? null;
};

function findNode(root: unknown, pred: (n: Record<string, unknown>) => boolean, maxNodes = 20000): Record<string, unknown> | null {
  const stack: unknown[] = [root];
  let seen = 0;
  while (stack.length && seen++ < maxNodes) {
    const n = stack.pop();
    if (!isRecord(n)) continue;
    if (pred(n)) return n;
    if (Array.isArray(n.children)) for (const c of n.children as unknown[]) stack.push(c);
  }
  return null;
}

export interface SceneParts { camera: Node3 | null; world: Node3 | null; ground: Node3 | null; weather: Node3 | null; tilemap: Node3 | null; tileData: TileDataLike | null }

const holdsPoints = (c: Node3): boolean => isRecord(c.children?.[0]) && 'pointsBuf' in (c.children[0] as object);
// Before 1973 the composite tilemap sat directly under Ground; 1973 wrapped it in `Ground > Tiles`; 2162 replaced it there
// with a tile mesh that has no points buffer (scene/tileMesh.ts). `Tiles` goes first: TravelForest builds its own tiles.
function findTilemap(ground: Node3): Pick<SceneParts, 'tilemap' | 'tileData'> | null {
  const kids = [...ground.children].sort((a, b) => Number(b.label === 'Tiles') - Number(a.label === 'Tiles'));
  for (const c of kids) {
    for (const n of [c, ...(c.children ?? [])]) {
      if (holdsPoints(n)) return { tilemap: n, tileData: n.children[0] as unknown as TileDataLike };
      if (isTileMesh(n)) return { tilemap: n, tileData: tileMeshData(n) };
    }
  }
  return null;
}

/** The Camera layers by label and the tilemap by its tile data, null where absent (no checks). */
export function findSceneParts(stage: unknown): SceneParts {
  const camera = findStageLayer(stage, 'Camera') as Node3 | null;
  const world = childByLabel(camera, 'World'), ground = childByLabel(camera, 'Ground'), weather = childByLabel(camera, 'Weather');
  const tm = ground ? findTilemap(ground) : null;
  return { camera, world, ground, weather, tilemap: tm?.tilemap ?? null, tileData: tm?.tileData ?? null };
}

const SCENE_LAYERS = new Set(['camera', 'world', 'ground', 'weather', 'tilemap']);
/** Only scene layers missing (resolveScene's names): the stage exists but the game is still building its scene. */
export const sceneNotBuilt = (missing: readonly string[]): boolean => missing.length > 0 && missing.every((m) => SCENE_LAYERS.has(m));

export function resolveScene(stage: unknown, renderer: unknown, app: unknown): SceneRefs | string[] {
  const missing: string[] = [];
  const { camera, world, ground, weather, tilemap, tileData } = findSceneParts(stage);
  if (!camera) return ['camera'];
  if (!world) missing.push('world');
  if (!ground) missing.push('ground');
  if (!weather) missing.push('weather');
  if (!tilemap) missing.push('tilemap');
  // Layouts the 3D scene reads by position (A V8): a drift draws a broken 3D, so it stays 2D with QPM-CAM3D-001.
  if (tileData && checkTileLayout(tileData.pointsBuf).verdict === 'drift') missing.push('tilemap-layout');
  if (world && checkDepthKeys(depthSamples(world.children)).verdict === 'drift') missing.push('depth-keys');
  const r = isRecord(renderer) ? renderer : null;
  const gl = r?.gl;
  if (!isRecord(gl) || typeof gl.texStorage2D !== 'function') missing.push('webgl2');
  // The render hook and the pointer remap wrap these; a drifted shape is 2D with a diagnostic, not a throw at install.
  if (typeof r?.render !== 'function') missing.push('render');
  const ev = r?.events;
  const root = isRecord(ev) ? ev.rootBoundary : null;
  if (!isRecord(ev) || typeof ev.mapPositionToPoint !== 'function' || !isRecord(root) || typeof root.hitTest !== 'function') missing.push('events');
  if (missing.length || !world || !ground || !weather || !tilemap || !tileData) return missing;
  const ticker = isRecord(app) ? app.ticker : null;
  return {
    app: isRecord(app) ? app : {},
    renderer: renderer as RendererLike,
    stage: stage as Node3,
    camera, world, ground, weather, tilemap, tileData,
    ticker: isRecord(ticker) && typeof ticker.maxFPS === 'number' ? (ticker as unknown as SceneRefs['ticker']) : null,
  };
}

export function resolveClasses(app: unknown, renderer: unknown, scene: SceneRefs): PixiClasses | string[] {
  const missing: string[] = [];
  let base: { Sprite?: unknown; Container?: unknown; Texture?: unknown; Rectangle?: unknown } = {};
  try { base = getCtors(app, renderer) as typeof base; } catch { missing.push('sprite'); }
  const Matrix = scene.camera.localTransform?.constructor;
  const g = findNode(scene.world, (n) => typeof n.rect === 'function' && 'context' in n)
    ?? findNode(scene.stage, (n) => typeof n.rect === 'function' && 'context' in n);
  // The Mesh/Shader precedent is a WeatherPatternMesh (present in clear weather); fall back to any stage mesh (spec §9.2).
  const isMesh = (n: unknown): boolean => isRecord(n) && isRecord(n.geometry) && isRecord((n.shader as { glProgram?: unknown } | undefined)?.glProgram);
  const mesh = (scene.weather.children.find(isMesh) ?? findNode(scene.stage, isMesh) ?? null) as Node3 | null;
  const shader = mesh?.shader as { constructor: unknown; glProgram: { constructor: unknown }; groups?: Record<string, { resources?: Record<string, unknown> }> } | undefined;
  const ug = shader ? Object.values(shader.groups ?? {}).flatMap((gr) => Object.values(gr?.resources ?? {})).find((r) => isRecord(r) && r.isUniformGroup === true) : null;
  // literal-list-justified: PIXI class names (PixiClasses interface keys) resolved from live instances; structural, not game data
  const out = {
    Sprite: base.Sprite, Container: base.Container, Texture: base.Texture, Rectangle: base.Rectangle,
    Matrix, Graphics: g?.constructor,
    Mesh: mesh ? ownerOf(mesh.constructor, 'geometry') : null,
    Geometry: mesh ? ownerOf((mesh.geometry as { constructor: unknown }).constructor, 'addAttribute') : null,
    Shader: shader ? ownerOf(shader.constructor, '_buildResourceAccessor') : null,
    GlProgram: shader?.glProgram.constructor ?? null,
    UniformGroup: isRecord(ug) ? (ug as { constructor: unknown }).constructor : null,
  };
  for (const [k, v] of Object.entries(out)) if (typeof v !== 'function') missing.push(k);
  const T = out.Texture as { WHITE?: unknown; EMPTY?: unknown } | undefined;
  if (!T?.WHITE || !T.EMPTY) missing.push('textureStatics');
  if (missing.length) return missing;
  return { ...out, MeshGeometry: resolveMeshGeometry(scene.stage) } as unknown as PixiClasses;
}

// Optional, looked up when first person needs it (live 2026-10-05 v1419: the in-canvas hotbar panel, frame + count badge;
// its slot row alone stops 18 px short of the frame. Responsive: x 132–772, top 201 on 903×303). The held item keeps
// clear of it (A W5); without it, it only stays inside the canvas.
export function resolveHotbar(stage: unknown): Node3 | null {
  const panel = childByLabel(childByLabel(findStageLayer(stage, 'UI'), 'InventoryModal'), 'InventoryContent');
  return panel && typeof panel.getBounds === 'function' ? panel : null;
}

// Optional (live 1411: the hunger bar fill and 311 NineSliceSprites carry one): PIXI's batched mesh geometry, through a
// live instance's prototype. Without it every fence wall draws as a perspective mesh, one draw call each.
export function resolveMeshGeometry(stage: unknown): unknown {
  const geomOf = (n: Record<string, unknown>): unknown => {
    if (isRecord(n.geometry)) return n.geometry;
    if (!isRecord(n._gpuData)) return null;
    for (const d of Object.values(n._gpuData)) {
      if (!isRecord(d)) continue;
      if (isRecord(d.geometry)) return d.geometry;
      if (isRecord(d.batchableMesh) && isRecord(d.batchableMesh.geometry)) return d.batchableMesh.geometry;
    }
    return null;
  };
  let cls: unknown = null;
  findNode(stage, (n) => {
    const g = geomOf(n);
    cls = isRecord(g) ? ownerOf((g as { constructor: unknown }).constructor, 'positions') : null;
    return cls !== null;
  });
  return cls;
}

// The map key's own structure check doesn't name collisionTiles (keys/garden.ts), which buildings.ts reads.
const isMap = (m: unknown): m is EngineSystems['map'] => isRecord(m) && typeof m.cols === 'number' && typeof m.rows === 'number'
  && typeof (m.collisionTiles as { has?: unknown } | undefined)?.has === 'function';

/** The world map (mapAtom, static, no seat needed); null while unresolved. */
export function readWorldMap(): unknown {
  try { return readSync('map'); } catch { return null; }
}

/** Seat systems the game doesn't give right now (spectator Task 12): the normal camera runs without camera-relative
 * WASD. A null mover alone is the D5 quarter-snap fallback, not a missing seat. */
export function seatMissing(s: EngineSystems): string[] {
  return s.directionalInput ? [] : ['directionalInput'];
}

/** A system replaced under an install (a room reconnect, live 2026-10-03): reinstall. A seat system that is absent now
 * is gone for now, not replaced; one that appears (seated after spectating) is new. */
export function systemsReplaced(now: EngineSystems, was: EngineSystems): boolean {
  const seat = (n: unknown, w: unknown): boolean => n !== null && n !== w;
  return now.zoomSys !== was.zoomSys || seat(now.directionalInput, was.directionalInput) || seat(now.mover, was.mover)
    || now.movementFallback !== was.movementFallback || now.petSystem !== was.petSystem || now.activity !== was.activity
    || now.tapRouter !== was.tapRouter || now.avatar !== was.avatar || now.map !== was.map
    || now.depthStrips !== was.depthStrips || now.gardenTiles !== was.gardenTiles || now.moon !== was.moon || now.cameraMirrors?.[0] !== was.cameraMirrors?.[0];
}

/** worldMap: readWorldMap() (a parameter so tests need no store). */
export function resolveSystems(engine: unknown, worldMap: unknown = null): EngineSystems | string[] {
  if (!isRecord(engine)) return ['engine'];
  const missing: string[] = [];
  const zoomSys = getEngineSystem(engine, 'zoom') as Record<string, unknown> | null;
  const zoom = isRecord(zoomSys) ? zoomSys.zoom : null;
  // The bridge reads effective/intentTileSize/overrideTileSize on every input (live 2026-10-04: numbers, override null);
  // a renamed overrideTileSize would read as "always blocked" and leave 3D silently dead.
  const zoomOk = isRecord(zoomSys) && isRecord(zoom) && typeof zoom.applyInputZoom === 'function' && typeof zoomSys.shouldBlockZoom === 'function'
    && typeof zoom.effective === 'number' && typeof zoom.intentTileSize === 'number' && 'overrideTileSize' in zoom;
  if (!zoomOk) missing.push('zoom');
  // Seat systems are optional: a seatless spectator has none (S §5.1); the normal camera loses camera-relative WASD.
  const di = getEngineSystem(engine, 'directionalInput') as Record<string, unknown> | null;
  const diOk = isRecord(di) && typeof di.updateDirectionState === 'function' && Array.isArray(di.keysPressed);
  const router = getEngineSystem(engine, 'worldTapRouter') as Record<string, unknown> | null;
  const mf = isRecord(router) ? router.movementFallback : null;
  if (!isRecord(mf) || typeof mf.isTapInBounds !== 'function') missing.push('worldTapRouter');
  const mv = getEngineSystem(engine, 'movement') as Record<string, unknown> | null;
  // The map's size sizes the floor, the far plane and the cull box; its collision tiles find walk-in buildings.
  const map = isMap(worldMap) ? worldMap : isRecord(mv) && isMap(mv.map) ? mv.map : null;
  if (!map) missing.push('map');
  const pet = getEngineSystem(engine, 'pet') as Record<string, unknown> | null;
  if (!isRecord(pet) || typeof pet.preDraw !== 'function') missing.push('pet');
  if (missing.length || !map) return missing;
  return {
    zoomSys: zoomSys as unknown as EngineSystems['zoomSys'],
    directionalInput: diOk ? (di as unknown as DirectionalInputLike) : null,
    mover: isRecord(mv) && typeof mv.attemptMove === 'function' && typeof mv.getMoveTarget === 'function' ? (mv as unknown as EngineSystems['mover']) : null,
    movementFallback: mf as unknown as EngineSystems['movementFallback'],
    map,
    petSystem: pet as unknown as EngineSystems['petSystem'],
    activity: resolveActivity(engine),
    // Optional (live 2026-10-04 build 1395, 17 claimants; beta 3668 WorldTapRouter.resolveClaimAt): without it a 3D tap
    // on a non-building goes to its foot point even when a claim covers that point in 2D.
    tapRouter: isRecord(router) && typeof router.resolveClaimAt === 'function' ? (router as unknown as EngineSystems['tapRouter']) : null,
    avatar: resolveAvatar(engine),
    clock: typeof engine.lastFrameTimeMs === 'number' ? (engine as unknown as EngineSystems['clock']) : null,
    depthStrips: resolveDepthStrips(engine),
    gardenTiles: resolveGardenTiles(engine),
    cameraMirrors: resolveCameraMirrors(engine),
    moon: resolveMoon(engine),
  };
}

const isDepthStrips = (v: unknown): v is EngineSystems['depthStrips'] =>
  isRecord(v) && isRecord(v.world) && v.strips instanceof Map && typeof v.update === 'function';

// Optional (live 1634): one manager per World. No system owns it by name; these two hold a reference (class fields).
function resolveDepthStrips(engine: Record<string, unknown>): EngineSystems['depthStrips'] {
  const paper = getEngineSystem(engine, 'paperstackChangelog');
  if (isRecord(paper) && isDepthStrips(paper.depthStrips)) return paper.depthStrips;
  const garden = getEngineSystem(engine, 'gardenObject');
  const views = isRecord(garden) ? garden.tileViews : null;
  if (views instanceof Map) for (const v of views.values()) return isRecord(v) && isDepthStrips(v.depthStrips) ? v.depthStrips : null;
  return null;
}

// Optional (live v1847): side-view decor walls (scene/sideDecor.ts shape-checks each view).
function resolveGardenTiles(engine: Record<string, unknown>): EngineSystems['gardenTiles'] {
  const garden = getEngineSystem(engine, 'gardenObject');
  return isRecord(garden) && garden.tileViews instanceof Map ? (garden as unknown as EngineSystems['gardenTiles']) : null;
}

// Optional (live 1634): the day/night system moves these with the 2D camera every frame.
function resolveCameraMirrors(engine: Record<string, unknown>): Node3[] | null {
  const sys = getEngineSystem(engine, 'dayNight');
  const m = isRecord(sys) ? sys.cameraMirrors : null;
  return Array.isArray(m) && m.length > 0 && m.every((n) => isRecord(n) && Array.isArray(n.children) && isRecord(n.position)) ? (m as Node3[]) : null;
}

function resolveMoon(engine: Record<string, unknown>): EngineSystems['moon'] {
  const sys = getEngineSystem(engine, 'moon');
  return isRecord(sys) && typeof sys.draw === 'function' && isRecord(sys.container) && Array.isArray(sys.container.children)
    ? (sys as unknown as EngineSystems['moon']) : null;
}

// Optional (live 2026-10-05 v1419: getSystem('avatar').views, a Map of AvatarView per player and NPC). Each view is
// shape-checked where it is read (scene/avatarSource.ts).
function resolveAvatar(engine: Record<string, unknown>): EngineSystems['avatar'] {
  const sys = getEngineSystem(engine, 'avatar');
  return isRecord(sys) && sys.views instanceof Map ? (sys as unknown as EngineSystems['avatar']) : null;
}

// Optional: the Automatic-FPS idle throttle (live 2026-10-04 build 1395 at page.rendererScope.performancePolicy; beta
// 3668 PerformancePolicy.ts). Without it 3D still works, at the game's idle rate while you only look around.
function resolveActivity(engine: Record<string, unknown>): EngineSystems['activity'] {
  const page = engine.page;
  const scope = isRecord(page) ? page.rendererScope : null;
  const policy = isRecord(scope) ? scope.performancePolicy : null;
  return isRecord(policy) && typeof policy.notifyActivity === 'function' ? (policy as unknown as EngineSystems['activity']) : null;
}

export function resolveCapabilities(): CapsResult {
  const refs = getPixiRefs();
  let engine: unknown = null;
  try { engine = readSync('quinoaEngine'); } catch { engine = null; }
  if (!refs?.stage || !refs.app || !isRecord(engine)) return { ok: false, missing: ['not-ready'], ready: false };
  const scene = resolveScene(refs.stage, refs.renderer, refs.app);
  if (Array.isArray(scene)) return { ok: false, missing: scene, ready: true };
  const classes = resolveClasses(refs.app, refs.renderer, scene);
  const systems = resolveSystems(engine, readWorldMap());
  const missing = [...(Array.isArray(classes) ? classes : []), ...(Array.isArray(systems) ? systems : [])];
  if (Array.isArray(classes) || Array.isArray(systems)) return { ok: false, missing, ready: true };
  return { ok: true, caps: { scene, classes, systems } };
}
