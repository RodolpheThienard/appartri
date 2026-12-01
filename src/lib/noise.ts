/**
 * Road and rail noise around a listing (DATA-05), from a "gradient map" shipped with the
 * extension: src/public/noise/idf-lden.png (scripts/build-noise.mjs), a grayscale image in
 * Web Mercator whose pixels (25 m) hold the Lden level of their 5 dB band.
 *
 * Source: strategic noise maps 2022 (cartes de bruit stratégiques, DRIEAT Île-de-France,
 * Licence Ouverte 2.0), roads, SNCF railways and RATP lines; covers the Métropole du Grand Paris.
 * Lden: average level over 24 h with evening and night weighted, modeled outside buildings at
 * 4 m height, street side. A flat on a courtyard or high up is often much quieter.
 *
 * Pixel values: 0 not mapped, 1 mapped and below 55 dB, 55 / 60 / 65 / 70 / 75 the band's lower
 * bound. A listing's level is the loudest pixel around it (its façades: zones exclude buildings).
 */
import type { LngLat } from './geo';

export const NOISE_PATH = '/noise/idf-lden.png';
export const NOISE_META_PATH = '/noise/idf-lden.json';

/** Bands of the maps, quietest first; a limit is one of them. */
export const NOISE_LEVELS = [55, 60, 65, 70, 75] as const;
export const DEFAULT_MAX_NOISE = 65;
/** Below the first band. */
export const QUIET = 50;

export interface NoiseMeta {
  /** Web Mercator meters of the west and north edges, and the pixel size. */
  west: number;
  north: number;
  cell: number;
  width: number;
  height: number;
}

export interface NoiseGrid extends NoiseMeta {
  data: Uint8Array;
}

export type NoiseLookup =
  /** `level`: lower bound of the band (55–75), or QUIET (50) below 55 dB. */
  | { status: 'found'; level: number }
  /** No map where the listing is. */
  | { status: 'outside' };

const EARTH_RADIUS = 6378137;

export function toMercator([lng, lat]: LngLat): [number, number] {
  return [(lng * Math.PI * EARTH_RADIUS) / 180, EARTH_RADIUS * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))];
}

export function fromMercator(x: number, y: number): LngLat {
  return [((x / EARTH_RADIUS) * 180) / Math.PI, ((2 * Math.atan(Math.exp(y / EARTH_RADIUS)) - Math.PI / 2) * 180) / Math.PI];
}

/** Corners of the grid (NW, NE, SE, SW), for a map image layer. */
export function gridCorners(meta: NoiseMeta): [LngLat, LngLat, LngLat, LngLat] {
  const east = meta.west + meta.width * meta.cell;
  const south = meta.north - meta.height * meta.cell;
  return [fromMercator(meta.west, meta.north), fromMercator(east, meta.north), fromMercator(east, south), fromMercator(meta.west, south)];
}

export function sanitizeNoiseMeta(input: unknown): NoiseMeta | null {
  const m = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : null;
  const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  if (!m || !num(m.west) || !num(m.north) || !num(m.cell) || !num(m.width) || !num(m.height)) return null;
  if ((m.cell as number) <= 0 || (m.width as number) < 1 || (m.height as number) < 1) return null;
  return { west: m.west as number, north: m.north as number, cell: m.cell as number, width: m.width as number, height: m.height as number };
}

/**
 * Pixels of an 8-bit grayscale PNG (the format the build script writes), without a canvas: works in
 * the background script, content scripts and tests alike, and keeps values exact.
 */
export async function decodeGrayPng(bytes: Uint8Array): Promise<{ width: number; height: number; data: Uint8Array }> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (!signature.every((b, i) => bytes[i] === b)) throw new Error('not a PNG');
  let width = 0;
  let height = 0;
  const idat: Uint8Array[] = [];
  for (let o = 8; o + 8 <= bytes.length; ) {
    const length = view.getUint32(o);
    const type = String.fromCharCode(...bytes.subarray(o + 4, o + 8));
    const body = bytes.subarray(o + 8, o + 8 + length);
    if (type === 'IHDR') {
      width = view.getUint32(o + 8);
      height = view.getUint32(o + 12);
      if (body[8] !== 8 || body[9] !== 0 || body[12] !== 0) throw new Error('only 8-bit grayscale, non-interlaced PNGs');
    } else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') break;
    o += 12 + length;
  }
  const compressed = new Blob(idat as BlobPart[]).stream().pipeThrough(new DecompressionStream('deflate'));
  const raw = new Uint8Array(await new Response(compressed).arrayBuffer());
  if (raw.length < (width + 1) * height) throw new Error('truncated PNG');
  const data = new Uint8Array(width * height);
  for (let row = 0; row < height; row++) {
    const filter = raw[row * (width + 1)]!;
    const line = row * (width + 1) + 1;
    for (let col = 0; col < width; col++) {
      const x = raw[line + col]!;
      const left = col > 0 ? data[row * width + col - 1]! : 0;
      const up = row > 0 ? data[(row - 1) * width + col]! : 0;
      const upLeft = row > 0 && col > 0 ? data[(row - 1) * width + col - 1]! : 0;
      let value: number;
      switch (filter) {
        case 0:
          value = x;
          break;
        case 1:
          value = x + left;
          break;
        case 2:
          value = x + up;
          break;
        case 3:
          value = x + ((left + up) >> 1);
          break;
        case 4: {
          const p = left + up - upLeft;
          const pa = Math.abs(p - left);
          const pb = Math.abs(p - up);
          const pc = Math.abs(p - upLeft);
          value = x + (pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft);
          break;
        }
        default:
          throw new Error(`PNG filter ${filter}`);
      }
      data[row * width + col] = value & 0xff;
    }
  }
  return { width, height, data };
}

export async function loadNoiseGrid(pngBytes: Uint8Array, metaJson: unknown): Promise<NoiseGrid | null> {
  const meta = sanitizeNoiseMeta(metaJson);
  if (!meta) return null;
  const image = await decodeGrayPng(pngBytes);
  if (image.width !== meta.width || image.height !== meta.height) return null;
  return { ...meta, data: image.data };
}

/** Pixels around a point taken as its façades: 1 → the 3 × 3 block (about 25 m each way). */
const FACADE_RADIUS = 1;

/** Noise level at a listing: the loudest pixel around it. */
export function noiseAt(grid: NoiseGrid, point: LngLat): NoiseLookup {
  const [x, y] = toMercator(point);
  const col = Math.floor((x - grid.west) / grid.cell);
  const row = Math.floor((grid.north - y) / grid.cell);
  if (col < 0 || row < 0 || col >= grid.width || row >= grid.height || grid.data[row * grid.width + col] === 0) {
    return { status: 'outside' };
  }
  let loudest = 0;
  for (let r = Math.max(0, row - FACADE_RADIUS); r <= Math.min(grid.height - 1, row + FACADE_RADIUS); r++) {
    for (let c = Math.max(0, col - FACADE_RADIUS); c <= Math.min(grid.width - 1, col + FACADE_RADIUS); c++) {
      loudest = Math.max(loudest, grid.data[r * grid.width + c]!);
    }
  }
  return { status: 'found', level: loudest >= NOISE_LEVELS[0] ? loudest : QUIET };
}

/** Lookup cache key: position (≈1 m). */
export function noiseKey(point: LngLat): string {
  return `${point[0].toFixed(5)},${point[1].toFixed(5)}`;
}

export function sanitizeMaxNoise(value: unknown): number | null {
  return NOISE_LEVELS.includes(value as (typeof NOISE_LEVELS)[number]) ? (value as number) : null;
}
