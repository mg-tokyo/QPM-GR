import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const ORIGIN = 'https://magicgarden.gg';
const BASE = `${ORIGIN}/version/2082/assets`;

const page = vi.hoisted(() => ({
  entries: [] as Array<{ name: string }>,
  meta: {} as Record<string, string>,
}));
vi.mock('../core/pageContext', () => ({
  pageWindow: {
    performance: { getEntriesByType: () => page.entries },
    document: {
      querySelector: (selector: string) => {
        const name = /meta\[name="([^"]+)"\]/.exec(selector)?.[1];
        const content = name ? page.meta[name] : undefined;
        return content === undefined ? null : { getAttribute: () => content };
      },
    },
  },
}));

const fetchMock = vi.fn(async (_url: string) => ({ ok: true, status: 200, text: async () => '{"bundles":[]}' }));

class ThrowingObserver {
  observe(): void { throw new Error('resource timing unavailable'); }
  disconnect(): void { /* noop */ }
}

async function loadModule(): Promise<typeof import('./manifest')> {
  vi.resetModules();
  return import('./manifest');
}

beforeEach(() => {
  page.entries = [];
  page.meta = {};
  fetchMock.mockClear();
  vi.stubGlobal('window', { location: { href: `${ORIGIN}/r/zzz`, origin: ORIGIN } });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('PerformanceObserver', ThrowingObserver);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('getAssetManifest', () => {
  it('falls back to manifest.rgba8.json when the game fetched no format manifest', async () => {
    const m = await loadModule();
    await m.getAssetManifest(BASE);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`${BASE}/manifest.rgba8.json`);
    expect(m.resolvedManifestFilename(BASE)).toBe('manifest.rgba8.json');
  });

  it('follows the format manifest the game itself fetched', async () => {
    page.entries = [{ name: `${BASE}/manifest.bc7.json` }];
    const m = await loadModule();
    await m.getAssetManifest(BASE);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`${BASE}/manifest.bc7.json`);
    expect(m.resolvedManifestFilename(BASE)).toBe('manifest.bc7.json');
  });

  it('never requests the removed plain manifest.json', async () => {
    const m = await loadModule();
    expect(m.resolvedManifestFilename(BASE)).not.toBe('manifest.json');
    await m.getAssetManifest(BASE);
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/manifest.json'))).toBe(false);
  });

  it('follows a content-addressed /runtime-assets/ manifest the game fetched (game 2162)', async () => {
    const url = `${ORIGIN}/runtime-assets/manifest.bc7.8dab0bb6d693814aba00.json`;
    page.entries = [{ name: `${ORIGIN}/runtime-assets/sprites-0.bc7.6380989912b83754d008.json` }, { name: url }];
    const m = await loadModule();
    await m.getAssetManifest(BASE);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(url);
  });

  it('falls back to the rgba8 manifest named by the page meta tag', async () => {
    page.meta['magiccircle-asset-manifest-rgba8'] = '/runtime-assets/manifest.rgba8.da4a2f7faafa9784a793.json';
    const m = await loadModule();
    await m.getAssetManifest(BASE);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`${ORIGIN}/runtime-assets/manifest.rgba8.da4a2f7faafa9784a793.json`);
  });

  it('shares one in-flight lookup between concurrent callers', async () => {
    fetchMock.mockImplementationOnce(async () => ({ ok: false, status: 404, text: async () => '' }));
    const m = await loadModule();
    const results = await Promise.allSettled([m.getAssetManifest(BASE), m.getAssetManifest(BASE), m.getAssetManifest(BASE)]);
    expect(results.every((r) => r.status === 'rejected')).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await m.getAssetManifest(BASE);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('atlas paths', () => {
  it('resolves origin-rooted atlas and page paths against the origin, relative ones against the base', async () => {
    const m = await loadModule();
    const atlas = '/runtime-assets/sprites-0.bc7.6380989912b83754d008.json';
    const page0 = m.relPath(atlas, 'sprites-0.fullsize.bc7.3f7040f1d290117f0c4a.ktx2');
    expect(m.assetUrl(BASE, atlas)).toBe(`${ORIGIN}${atlas}`);
    expect(m.assetUrl(BASE, page0)).toBe(`${ORIGIN}/runtime-assets/sprites-0.fullsize.bc7.3f7040f1d290117f0c4a.ktx2`);
    expect(m.assetUrl(BASE, 'atlases/sprites-0.json')).toBe(`${BASE}/atlases/sprites-0.json`);
  });

  it('skips the sfx atlas and pet silhouettes that sit beside the sprite atlases', async () => {
    const m = await loadModule();
    const jsons = m.extractAtlasJsons({
      bundles: [
        { name: 'default', assets: [
          { alias: ['atlases/sprites-0.json'], src: [{ src: '/runtime-assets/sprites-0.bc7.aa11bb22.json' }] },
          { alias: ['rive/pets-silhouettes.json'], src: [{ src: '/runtime-assets/pets-silhouettes.cc33dd44.json' }] },
        ] },
        { name: 'audio', assets: [{ alias: ['audio/sfx/sfx-atlas'], src: [{ src: '/runtime-assets/sfx.ee55ff66.json' }] }] },
      ],
    });
    expect([...jsons]).toEqual(['/runtime-assets/sprites-0.bc7.aa11bb22.json']);
  });
});
