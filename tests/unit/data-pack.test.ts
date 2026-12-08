import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { CITIES } from '@/lib/cities';
import { DATA_BASE, fetchData, fileUrl, installPack, isPackInstalled, packOf, sanitizeManifest, type DataManifest } from '@/lib/data-pack';

const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const FILES = { 'shops.json': '{"shops":1}', 'stations.json': '{"stations":2}' };
const MANIFEST: DataManifest = {
  packs: { bordeaux: { date: '2026-12-08', files: Object.fromEntries(Object.entries(FILES).map(([name, text]) => [name, { size: text.length, sha256: sha(text) }])) } },
};

/** A Cache API with the few methods data-pack uses. */
function fakeCaches() {
  const entries = new Map<string, Response>();
  const cache = {
    match: async (url: string, options?: { ignoreSearch?: boolean }) => {
      for (const [key, response] of entries) if (key === url || (options?.ignoreSearch && key.split('?')[0] === url)) return response.clone();
      return undefined;
    },
    put: async (url: string, response: Response) => void entries.set(url, response),
    keys: async () => [...entries.keys()].map((url) => ({ url })),
    delete: async (request: { url: string }) => entries.delete(request.url),
  };
  return { entries, caches: { open: async () => cache } };
}

let store: ReturnType<typeof fakeCaches>;
let requests: string[];
let served: Record<string, string>;

beforeEach(async () => {
  fakeBrowser.reset();
  vi.resetModules();
  store = fakeCaches();
  requests = [];
  served = { 'manifest.json': JSON.stringify(MANIFEST), 'bordeaux/shops.json': FILES['shops.json'], 'bordeaux/stations.json': FILES['stations.json'] };
  vi.stubGlobal('caches', store.caches);
  vi.stubGlobal('fetch', async (input: string) => {
    requests.push(input);
    const path = input.slice(DATA_BASE.length + 1).split('?')[0]!;
    return path in served ? new Response(served[path]) : new Response('', { status: 404 });
  });
});
afterEach(() => vi.unstubAllGlobals());

/** The module afresh (it remembers the manifest it read). */
const load = () => import('@/lib/data-pack');

describe('data packs', () => {
  it('maps the open cities to a pack', () => {
    expect(packOf('paris')).toBe('idf');
    expect(packOf('bordeaux')).toBe('bordeaux');
    expect(packOf('lyon')).toBeNull();
    expect(packOf(null)).toBeNull();
    for (const city of CITIES.filter((c) => c.available)) expect(packOf(city.id)).not.toBeNull();
  });

  it('keeps only well-formed packs and files of a manifest', () => {
    const manifest = sanitizeManifest({
      packs: {
        bordeaux: { date: '2026-12-08T10:00', files: { 'shops.json': { size: 3, sha256: sha('x') }, '../evil.json': { size: 3, sha256: sha('x') }, 'vibe.png': { size: -1, sha256: 'zz' } } },
        atlantis: { date: '2026-12-08', files: {} },
        idf: 'oops',
      },
    });
    expect(manifest).toEqual({ packs: { bordeaux: { date: '2026-12-08', files: { 'shops.json': { size: 3, sha256: sha('x') } } } } });
    expect(sanitizeManifest(null)).toBeNull();
  });

  it('the manifest in the repository is valid and lists every pack file', () => {
    const manifest = JSON.parse(readFileSync('website/data/v1/manifest.json', 'utf8'));
    expect(sanitizeManifest(manifest)).toEqual(manifest);
    for (const [pack, { files }] of Object.entries(manifest.packs as DataManifest['packs'])) {
      for (const [name, file] of Object.entries(files!)) {
        const bytes = readFileSync(`website/data/v1/${pack}/${name}`);
        expect(createHash('sha256').update(bytes).digest('hex'), `${pack}/${name}: run npm run data:manifest`).toBe(file!.sha256);
      }
    }
  });

  it('downloads a file once, then serves it from the cache', async () => {
    const data = await load();
    expect(await (await data.fetchData('bordeaux', 'shops.json')).text()).toBe(FILES['shops.json']);
    expect(await (await data.fetchData('bordeaux', 'shops.json')).text()).toBe(FILES['shops.json']);
    expect(requests.filter((url) => url.includes('shops.json'))).toHaveLength(1);
    expect(requests.filter((url) => url.includes('manifest.json'))).toHaveLength(1);
  });

  it('refuses a file that does not match the manifest', async () => {
    served['bordeaux/shops.json'] = '{"tampered":1}';
    await expect(fetchData('bordeaux', 'shops.json')).rejects.toThrow();
    expect(store.entries.size).toBe(0);
  });

  it('rejects a file the pack does not have', async () => {
    const data = await load();
    await expect(data.fetchData('bordeaux', 'noise-outer-lden.png')).rejects.toThrow();
  });

  it('installs a pack with its progress, and drops the older versions of its files', async () => {
    const data = await load();
    store.entries.set(`${DATA_BASE}/bordeaux/shops.json?v=old`, new Response('old'));
    const progress: number[] = [];
    expect(await data.isPackInstalled('bordeaux')).toBe(false);
    expect(await data.installPack('bordeaux', ({ done, total }) => progress.push(done / total))).toBe(true);
    expect(progress.at(-1)).toBe(1);
    expect(await data.isPackInstalled('bordeaux')).toBe(true);
    expect([...store.entries.keys()].sort()).toEqual(
      Object.entries(MANIFEST.packs.bordeaux!.files)
        .map(([name, file]) => fileUrl('bordeaux', name as 'shops.json', file!.sha256))
        .sort(),
    );
  });

  it('works offline with what it kept, even without the manifest', async () => {
    const data = await load();
    expect(await data.installPack('bordeaux')).toBe(true);
    // Next start, offline, the stored manifest forgotten.
    vi.resetModules();
    fakeBrowser.reset();
    served = {};
    const offline = await load();
    expect(await (await offline.fetchData('bordeaux', 'stations.json')).text()).toBe(FILES['stations.json']);
    expect(await offline.installPack('bordeaux')).toBe(false);
  });

  it('checks the manifest again only after a month', async () => {
    const data = await load();
    await data.getManifest();
    vi.resetModules();
    await (await load()).getManifest();
    expect(requests.filter((url) => url.includes('manifest.json'))).toHaveLength(1);
    const key = 'dataManifest';
    const stored = (await fakeBrowser.storage.local.get(key))[key] as { checkedAt: number };
    await fakeBrowser.storage.local.set({ [key]: { ...stored, checkedAt: Date.now() - 31 * 24 * 3600 * 1000 } });
    vi.resetModules();
    await (await load()).getManifest();
    expect(requests.filter((url) => url.includes('manifest.json'))).toHaveLength(2);
  });
});

it('a city pack is not installed before its manifest is known', async () => {
  served = {};
  expect(await isPackInstalled('bordeaux')).toBe(false);
  expect(await installPack('bordeaux')).toBe(false);
});
