import type { Manifest, AtlasData } from './types';
import { pageWindow } from '../core/pageContext';
import { gmHttpRequest } from '../utils/gm';

const REQUEST_TIMEOUT_MS = 20000;

function isSameOrigin(url: string): boolean {
  try {
    return new URL(url, window.location.href).origin === window.location.origin;
  } catch {
    return false;
  }
}

function fetchRequest(url: string, type: 'text' | 'blob'): Promise<any> {
  const init: RequestInit = {};
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    init.signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  }
  if (type === 'blob') {
    return fetch(url, init).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status} (${url})`);
      return r.blob();
    });
  }
  return fetch(url, init).then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status} (${url})`);
    return r.text().then((text) => ({ responseText: text }));
  });
}

/**
 * Same-origin URLs (all game assets — the base is built from location.origin)
 * use plain fetch: Violentmonkey MV3 can drop GM_xmlhttpRequest callbacks
 * entirely (no onload/onerror ever fires), which hung sprite boot forever and
 * blocked UI creation. GM path is kept for cross-origin only, with a real
 * `timeout` value — without it ontimeout never fires.
 */
async function gmRequest(url: string, type: 'text' | 'blob'): Promise<any> {
  if (isSameOrigin(url)) {
    return fetchRequest(url, type);
  }

  const r = await gmHttpRequest(url, type === 'blob'
    ? { timeoutMs: REQUEST_TIMEOUT_MS, responseType: 'blob' }
    : { timeoutMs: REQUEST_TIMEOUT_MS });
  if (r.kind === 'unavailable') return fetchRequest(url, type);
  if (r.kind === 'error') throw new Error(`Network error (${url})`);
  if (r.kind === 'timeout') throw new Error(`Timeout (${url})`);
  if (r.status < 200 || r.status >= 300) throw new Error(`HTTP ${r.status} (${url})`);
  return r;
}

export async function getJSON<T = any>(url: string): Promise<T> {
  const response = await gmRequest(url, 'text');
  const text = response.responseText || response;
  return JSON.parse(text) as T;
}

// Game ≥1973 serves `manifest.<gpu-format>.json` (bc7/astc/…, picked from GPU caps) and 404s
// the plain `manifest.json`; follow whichever one the game itself fetched. The devs' fallback is
// rgba8: works on any GPU, same aliases (live 2082: 370/370), raw RGBA8 KTX2 pages.
// Game ≥2162 content-addresses them: `/runtime-assets/manifest.<fmt>.<hash>.json`, each format's
// URL published in `<meta name="magiccircle-asset-manifest-<fmt>">` (quinoaAssetResolver chunk).
const FORMAT_MANIFEST_RE = /\/manifest\.[a-z0-9]+(?:\.[a-f0-9]{8,})?\.json(?:[?#]|$)/i;
const RUNTIME_ASSETS_DIR = '/runtime-assets/';
const FALLBACK_FORMAT = 'rgba8';
const FALLBACK_MANIFEST = `manifest.${FALLBACK_FORMAT}.json`;
const MANIFEST_META_PREFIX = 'magiccircle-asset-manifest-';
const GAME_MANIFEST_WAIT_MS = 15000;
const resolvedManifestUrls = new Map<string, string>();
const pendingManifests = new Map<string, Promise<unknown>>();

function originOf(base: string): string {
  try {
    return new URL(base, window.location.href).origin;
  } catch {
    return window.location.origin;
  }
}

/** Manifest and atlas paths are origin-rooted (`/runtime-assets/…`, game ≥2162) or relative to the assets base. */
export function assetUrl(base: string, path: string): string {
  return absoluteUrl(path, base, originOf(base));
}

function findGameManifestUrl(base: string): string | null {
  const prefixes = [joinPath(base, ''), `${originOf(base)}${RUNTIME_ASSETS_DIR}`];
  try {
    for (const entry of pageWindow.performance?.getEntriesByType?.('resource') ?? []) {
      const url = entry.name;
      if (typeof url !== 'string' || !FORMAT_MANIFEST_RE.test(url)) continue;
      if (prefixes.some((prefix) => url.startsWith(prefix))) return url;
    }
  } catch { /* resource timing unavailable */ }
  return null;
}

function metaManifestUrl(base: string, format: string): string | null {
  try {
    const meta = pageWindow.document?.querySelector?.(`meta[name="${MANIFEST_META_PREFIX}${format}"]`);
    const content = meta?.getAttribute('content')?.trim();
    return content ? assetUrl(base, content) : null;
  } catch {
    return null;
  }
}

function waitForGameManifestUrl(base: string, ms: number): Promise<string | null> {
  return new Promise((resolve) => {
    let observer: PerformanceObserver | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = (url: string | null): void => {
      if (timer) clearTimeout(timer);
      timer = null;
      try { observer?.disconnect(); } catch { /* ignore */ }
      observer = null;
      resolve(url);
    };
    try {
      observer = new PerformanceObserver(() => {
        const url = findGameManifestUrl(base);
        if (url) finish(url);
      });
      observer.observe({ entryTypes: ['resource'] });
    } catch {
      finish(findGameManifestUrl(base));
      return;
    }
    timer = setTimeout(() => finish(findGameManifestUrl(base)), ms);
    const already = findGameManifestUrl(base);
    if (already) finish(already);
  });
}

/** Filename the current base's manifest resolved to; the rgba8 fallback before the first resolve. */
export function resolvedManifestFilename(base: string): string {
  const url = resolvedManifestUrls.get(base);
  return url ? url.slice(url.lastIndexOf('/') + 1).replace(/[?#].*$/, '') : FALLBACK_MANIFEST;
}

// Sprites, pet Rive and audio all ask at boot; share one lookup so a failure is one request, not four.
export function getAssetManifest<T = Manifest>(base: string): Promise<T> {
  const cached = resolvedManifestUrls.get(base);
  if (cached) return getJSON<T>(cached);

  const pending = pendingManifests.get(base);
  if (pending) return pending as Promise<T>;

  const lookup = (async () => {
    const gameUrl = findGameManifestUrl(base) ?? await waitForGameManifestUrl(base, GAME_MANIFEST_WAIT_MS);
    const url = gameUrl ?? metaManifestUrl(base, FALLBACK_FORMAT) ?? joinPath(base, FALLBACK_MANIFEST);
    const manifest = await getJSON<T>(url);
    resolvedManifestUrls.set(base, url);
    return manifest;
  })().finally(() => pendingManifests.delete(base));
  pendingManifests.set(base, lookup);
  return lookup;
}

export async function getBlob(url: string): Promise<Blob> {
  const response = await gmRequest(url, 'blob');
  return response.response || response;
}

export function blobToImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.decoding = 'async';
    img.crossOrigin = 'anonymous';

    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Image decode failed'));
    };

    img.src = url;
  });
}

export function joinPath(base: string, path: string): string {
  return base.replace(/\/?$/, '/') + String(path || '').replace(/^\//, '');
}

export type ManifestSrcEntry = string | { src?: string };

export type ManifestLike = {
  bundles?: Array<{
    assets?: Array<{
      alias?: string[];
      src?: ManifestSrcEntry[];
    }>;
  }>;
};

export function firstSrc(entries: ManifestSrcEntry[] | undefined): string | null {
  for (const entry of entries ?? []) {
    const src = typeof entry === 'string' ? entry : entry?.src;
    if (typeof src === 'string' && src) return src;
  }
  return null;
}

/** Manifest srcs are absolute URLs, origin-rooted (`/runtime-assets/…`) or relative to the assets base. */
export function absoluteUrl(path: string, base: string, origin: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  if (path.startsWith('/')) return `${origin}${path}`;
  return joinPath(base, path);
}

export function findManifestAssetUrl(manifest: ManifestLike, alias: string, base: string, origin: string): string | null {
  for (const bundle of manifest.bundles ?? []) {
    for (const asset of bundle.assets ?? []) {
      if (!asset.alias?.includes(alias)) continue;
      const src = firstSrc(asset.src);
      if (src) return absoluteUrl(src, base, origin);
    }
  }
  return null;
}

export function dirOf(path: string): string {
  return path.lastIndexOf('/') >= 0 ? path.slice(0, path.lastIndexOf('/') + 1) : '';
}

export function relPath(base: string, path: string): string {
  if (typeof path !== 'string') return path;
  return path.startsWith('/') ? path.slice(1) : dirOf(base) + path;
}

export function extractAtlasJsons(manifest: Manifest): Set<string> {
  const jsons = new Set<string>();

  for (const bundle of manifest.bundles || []) {
    for (const asset of bundle.assets || []) {
      // Game ≥2162 roots the sfx atlas and pet silhouettes beside the sprite atlases in /runtime-assets/.
      if ((asset.alias ?? []).some((alias) => /^(?:audio|rive)\//.test(alias))) continue;
      for (const srcItem of asset.src || []) {
        const src = typeof srcItem === 'string' ? srcItem : (srcItem as any).src;
        if (typeof src !== 'string') continue;
        if (!src.endsWith('.json')) continue;
        if (/^manifest(?:\.[a-z0-9]+)?\.json$/i.test(src)) continue;
        if (src.startsWith('audio/')) continue;

        jsons.add(src);
      }
    }
  }

  return jsons;
}

/**
 * Loads all atlas JSON files from manifest, following related_multi_packs
 */
export async function loadAtlasJsons(
  base: string,
  manifest: Manifest
): Promise<Record<string, AtlasData>> {
  const jsons = extractAtlasJsons(manifest);
  const seen = new Set<string>();
  const data: Record<string, AtlasData> = {};

  const loadOne = async (path: string): Promise<void> => {
    if (seen.has(path)) return;
    seen.add(path);

    const json = await getJSON<AtlasData>(assetUrl(base, path));
    data[path] = json;

    // Handle related multi-packs (sprites split across multiple atlases)
    if (json?.meta?.related_multi_packs) {
      for (const rel of json.meta.related_multi_packs) {
        await loadOne(relPath(path, rel));
      }
    }
  };

  await Promise.all(Array.from(jsons).map((p) => loadOne(p)));

  return data;
}

export function isAtlas(j: any): j is AtlasData {
  return j && typeof j === 'object' && j.frames && j.meta && typeof j.meta.image === 'string';
}

export function splitKey(key: string): string[] {
  return String(key || '')
    .split('/')
    .filter(Boolean);
}

export function categoryOf(key: string, catLevels = 1): string {
  const parts = splitKey(key);
  const start = parts[0] === 'sprite' || parts[0] === 'sprites' ? 1 : 0;
  const width = Math.max(1, catLevels | 0);
  return parts.slice(start, start + width).join('/') || 'misc';
}

/**
 * Parses animation frame from key (e.g., "sprite_001.png" → { baseKey, idx: 1 })
 */
export function animParse(key: string): { baseKey: string; idx: number; frameKey: string } | null {
  const parts = splitKey(key);
  const last = parts[parts.length - 1];
  const match = last && last.match(/^(.*?)(?:[_-])(\d{1,6})(\.[a-z0-9]+)?$/i);

  if (!match) return null;

  const baseName = (match[1] || '') + (match[3] || '');
  const idx = Number(match[2]);

  if (!baseName || !Number.isFinite(idx)) return null;

  return {
    baseKey: parts.slice(0, -1).concat(baseName).join('/'),
    idx,
    frameKey: key,
  };
}
