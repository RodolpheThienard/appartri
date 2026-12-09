/**
 * City data packs (COVER-04): shops, stations, rail network and gradient maps (noise, vibe,
 * density) of each city, downloaded from the website instead of shipped with the extension.
 *
 * - The website (GitHub Pages, CORS open, no extra permission) serves `data/v1/<pack>/<file>` and
 *   `data/v1/manifest.json`, which lists every pack's files with their size and SHA-256.
 * - A pack is downloaded when its city is picked and on extension updates; files are checked
 *   against the manifest and kept with the Cache API, so the extension works offline afterwards.
 * - The manifest is checked again at most once a month (on extension start).
 * - Test builds (`WXT_BUNDLED_DATA=1`) ship the packs under `/data/` and never download.
 *
 * Only public data goes out: the request names the pack (the city), nothing about the user.
 */
import { browser } from 'wxt/browser';
import type { CityId } from './cities';

export const DATA_BASE = 'https://appartri.unimplemented.fr/data/v1';
const MANIFEST_URL = `${DATA_BASE}/manifest.json`;
const CACHE_NAME = 'appartri-data-v1';
const MANIFEST_KEY = 'local:dataManifest';
/** How often the manifest is checked for newer data. */
export const MANIFEST_MAX_AGE_MS = 30 * 24 * 3600 * 1000;
const BUNDLED = import.meta.env.WXT_BUNDLED_DATA === '1';

export const PACK_IDS = ['idf', 'bordeaux'] as const;
export type PackId = (typeof PACK_IDS)[number];

/** Pack holding a city's data (null: none yet). */
const CITY_PACKS: Partial<Record<CityId, PackId>> = { paris: 'idf', bordeaux: 'bordeaux' };

export function packOf(city: CityId | null): PackId | null {
  return (city && CITY_PACKS[city]) ?? null;
}

/** Files a pack may hold; a missing one means the city has no such data. */
export type DataFile =
  | 'shops.json'
  | 'stations.json'
  | 'transit.json'
  | 'stops.json'
  | 'density.png'
  | 'density.json'
  | 'vibe.png'
  | 'vibe-late.png'
  | 'vibe.json'
  | 'noise-lden.png'
  | 'noise-lden.json'
  | 'noise-ln.png'
  | 'noise-ln.json'
  | 'noise-outer-lden.png'
  | 'noise-outer-lden.json'
  | 'noise-outer-ln.png'
  | 'noise-outer-ln.json';

export interface PackFile {
  size: number;
  sha256: string;
}
export interface Pack {
  /** Date of the data, YYYY-MM-DD. */
  date: string;
  files: Partial<Record<DataFile, PackFile>>;
}
export interface DataManifest {
  packs: Partial<Record<PackId, Pack>>;
}

const isHex = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

/** Keeps the well-formed packs and files of a manifest read from the network or storage. */
export function sanitizeManifest(value: unknown): DataManifest | null {
  const packs = (value as { packs?: unknown } | null)?.packs;
  if (!packs || typeof packs !== 'object') return null;
  const out: DataManifest = { packs: {} };
  for (const id of PACK_IDS) {
    const pack = (packs as Record<string, unknown>)[id] as { date?: unknown; files?: unknown } | undefined;
    if (!pack || typeof pack.date !== 'string' || !pack.files || typeof pack.files !== 'object') continue;
    const files: Pack['files'] = {};
    for (const [name, file] of Object.entries(pack.files as Record<string, unknown>)) {
      const { size, sha256 } = (file ?? {}) as { size?: unknown; sha256?: unknown };
      if (!/^[a-z-]+\.(json|png)$/.test(name) || typeof size !== 'number' || !(size > 0) || !isHex(sha256)) continue;
      files[name as DataFile] = { size, sha256 };
    }
    out.packs[id] = { date: pack.date.slice(0, 10), files };
  }
  return out;
}

interface StoredManifest {
  checkedAt: number;
  manifest: DataManifest;
}

async function storedManifest(): Promise<StoredManifest | null> {
  const key = MANIFEST_KEY.slice('local:'.length);
  const stored = (await browser.storage.local.get(key))[key] as Partial<StoredManifest> | undefined;
  const manifest = sanitizeManifest(stored?.manifest);
  return manifest && typeof stored?.checkedAt === 'number' ? { checkedAt: stored.checkedAt, manifest } : null;
}

let manifestAsked: Promise<DataManifest | null> | null = null;

/**
 * The manifest: the stored one while recent (or when offline), else a fresh one.
 * `fresh` checks the network now (extension update).
 */
export function getManifest(fresh = false): Promise<DataManifest | null> {
  if (BUNDLED) return Promise.resolve(null);
  if (fresh) manifestAsked = null;
  return (manifestAsked ??= (async () => {
    const stored = await storedManifest();
    if (stored && !fresh && Date.now() - stored.checkedAt < MANIFEST_MAX_AGE_MS) return stored.manifest;
    try {
      const response = await fetch(MANIFEST_URL, { cache: 'no-cache' });
      const manifest = response.ok ? sanitizeManifest(await response.json()) : null;
      if (!manifest) return stored?.manifest ?? null;
      await browser.storage.local.set({ [MANIFEST_KEY.slice('local:'.length)]: { checkedAt: Date.now(), manifest } });
      return manifest;
    } catch {
      return stored?.manifest ?? null;
    }
  })().then((manifest) => {
    if (!manifest) manifestAsked = null;
    return manifest;
  }));
}

/** The file's address: its hash in the query, so a new version is a new cache entry. */
export function fileUrl(pack: PackId, file: DataFile, sha256: string): string {
  return `${DATA_BASE}/${pack}/${file}?v=${sha256.slice(0, 16)}`;
}

async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

const openCache = (): Promise<Cache | null> => caches.open(CACHE_NAME).catch(() => null);

/** Downloads in progress, by address: a layer and the pack download may ask at once. */
const downloading = new Map<string, Promise<Response>>();

function download(cache: Cache | null, url: string, expected: PackFile): Promise<Response> {
  let pending = downloading.get(url);
  if (!pending) {
    pending = downloadOnce(cache, url, expected).finally(() => downloading.delete(url));
    downloading.set(url, pending);
  }
  return pending.then((response) => response.clone());
}

/** Downloads a file, checks it against the manifest and keeps it. */
async function downloadOnce(cache: Cache | null, url: string, expected: PackFile): Promise<Response> {
  const response = await fetch(url, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const bytes = await response.arrayBuffer();
  if ((await sha256Hex(bytes)) !== expected.sha256) throw new Error('Corrupted download');
  const kept = new Response(bytes, { headers: { 'Content-Type': response.headers.get('Content-Type') ?? '' } });
  await cache?.put(url, kept.clone()).catch(() => undefined);
  return kept;
}

/**
 * A file of a pack: from the extension (test builds), the cache, or the website. Rejects when the
 * pack has no such file or it cannot be had (offline before the first download).
 */
export async function fetchData(pack: PackId, file: DataFile): Promise<Response> {
  if (BUNDLED) {
    const response = await fetch(browser.runtime.getURL(`/data/${pack}/${file}` as '/'));
    if (!response.ok) throw new Error(`No ${file} for ${pack}`);
    return response;
  }
  const cache = await openCache();
  const manifest = await getManifest();
  const expected = manifest?.packs[pack]?.files[file];
  if (!expected) {
    // No manifest (offline on first run, or the website is down): any copy kept before.
    const kept = await cache?.match(`${DATA_BASE}/${pack}/${file}`, { ignoreSearch: true });
    if (kept) return kept;
    throw new Error(`No ${file} for ${pack}`);
  }
  const url = fileUrl(pack, file, expected.sha256);
  return (await cache?.match(url)) ?? download(cache, url, expected);
}

export interface PackProgress {
  done: number;
  total: number;
}

/**
 * Downloads every file of a pack not kept yet, then drops older versions of its files.
 * Resolves to false when the pack could not be completed.
 */
export async function installPack(pack: PackId, onProgress?: (progress: PackProgress) => void): Promise<boolean> {
  if (BUNDLED) return true;
  const manifest = await getManifest();
  const files = manifest?.packs[pack]?.files;
  if (!files) return false;
  const cache = await openCache();
  const entries = Object.entries(files) as [DataFile, PackFile][];
  const total = entries.reduce((sum, [, file]) => sum + file.size, 0);
  let done = 0;
  let complete = true;
  for (const [name, file] of entries) {
    const url = fileUrl(pack, name, file.sha256);
    try {
      if (!(await cache?.match(url))) await download(cache, url, file);
    } catch {
      complete = false;
    }
    done += file.size;
    onProgress?.({ done, total });
  }
  if (cache) {
    const current = new Set(entries.map(([name, file]) => fileUrl(pack, name, file.sha256)));
    for (const request of await cache.keys()) {
      if (request.url.startsWith(`${DATA_BASE}/${pack}/`) && !current.has(request.url)) await cache.delete(request);
    }
  }
  return complete;
}

/** True when every file of the pack is kept (or shipped). */
export async function isPackInstalled(pack: PackId): Promise<boolean> {
  if (BUNDLED) return true;
  const files = (await getManifest())?.packs[pack]?.files;
  const cache = await openCache();
  if (!files || !cache) return false;
  for (const [name, file] of Object.entries(files) as [DataFile, PackFile][]) {
    if (!(await cache.match(fileUrl(pack, name, file.sha256)))) return false;
  }
  return true;
}

/** Total size of a pack's files, in bytes (0 when unknown). */
export async function packSize(pack: PackId): Promise<number> {
  const files = (await getManifest())?.packs[pack]?.files ?? {};
  return Object.values(files).reduce((sum, file) => sum + file.size, 0);
}

/** The pack's file as JSON, null when missing or unreadable. */
export const dataJson = (pack: PackId, file: DataFile): Promise<unknown> =>
  fetchData(pack, file)
    .then((response) => response.json() as Promise<unknown>)
    .catch(() => null);

/** The pack's file as bytes, null when missing. */
export const dataBytes = (pack: PackId, file: DataFile): Promise<Uint8Array | null> =>
  fetchData(pack, file)
    .then((response) => response.arrayBuffer())
    .then((buffer) => new Uint8Array(buffer))
    .catch(() => null);

/** The pack of the city a page shows (the settings page shows one city; it reloads on a switch). */
let pagePack: PackId | null = null;
export function setPagePack(pack: PackId | null): void {
  pagePack = pack;
}
export const getPagePack = (): PackId | null => pagePack;
/** A file of the page's pack as JSON (null: none). */
export const pageJson = (file: DataFile): Promise<unknown> => (pagePack ? dataJson(pagePack, file) : Promise.resolve(null));
/** A file of the page's pack as bytes (null: none). */
export const pageBytes = (file: DataFile): Promise<Uint8Array | null> => (pagePack ? dataBytes(pagePack, file) : Promise.resolve(null));
