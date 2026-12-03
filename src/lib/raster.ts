/**
 * Gradient maps shipped with the extension (noise, neighborhood vibe): 8-bit grayscale PNGs in
 * Web Mercator with a JSON georeference, written by scripts/lib/png.mjs, decoded here without a
 * canvas (background script, settings page and tests alike), values kept exact.
 */
import type { LngLat } from './geo';

export interface GridMeta {
  /** Web Mercator meters of the west and north edges, and the pixel size. */
  west: number;
  north: number;
  cell: number;
  width: number;
  height: number;
}

export interface Grid extends GridMeta {
  data: Uint8Array;
}

const EARTH_RADIUS = 6378137;

export function toMercator([lng, lat]: LngLat): [number, number] {
  return [(lng * Math.PI * EARTH_RADIUS) / 180, EARTH_RADIUS * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))];
}

export function fromMercator(x: number, y: number): LngLat {
  return [((x / EARTH_RADIUS) * 180) / Math.PI, ((2 * Math.atan(Math.exp(y / EARTH_RADIUS)) - Math.PI / 2) * 180) / Math.PI];
}

/** Corners of the grid (NW, NE, SE, SW), for a map image layer. */
export function gridCorners(meta: GridMeta): [LngLat, LngLat, LngLat, LngLat] {
  const east = meta.west + meta.width * meta.cell;
  const south = meta.north - meta.height * meta.cell;
  return [fromMercator(meta.west, meta.north), fromMercator(east, meta.north), fromMercator(east, south), fromMercator(meta.west, south)];
}

export function sanitizeGridMeta(input: unknown): GridMeta | null {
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
  // Unfilter row by row (the filter is per row; the maps use "none" and "up"): a per-pixel switch
  // made decoding the 50 m noise map ~50× slower.
  const data = new Uint8Array(width * height);
  for (let row = 0; row < height; row++) {
    const src = row * (width + 1) + 1;
    const dst = row * width;
    const prev = dst - width;
    const filter = raw[src - 1]!;
    const line = raw.subarray(src, src + width);
    if (filter === 0 || (filter === 2 && row === 0)) {
      data.set(line, dst);
    } else if (filter === 1) {
      let left = 0;
      for (let col = 0; col < width; col++) data[dst + col] = left = (line[col]! + left) & 0xff;
    } else if (filter === 2) {
      for (let col = 0; col < width; col++) data[dst + col] = line[col]! + data[prev + col]!;
    } else if (filter === 3 || filter === 4) {
      for (let col = 0; col < width; col++) {
        const left = col > 0 ? data[dst + col - 1]! : 0;
        const up = row > 0 ? data[prev + col]! : 0;
        if (filter === 3) {
          data[dst + col] = line[col]! + ((left + up) >> 1);
          continue;
        }
        const upLeft = row > 0 && col > 0 ? data[prev + col - 1]! : 0;
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        data[dst + col] = line[col]! + (pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft);
      }
    } else {
      throw new Error(`PNG filter ${filter}`);
    }
  }
  return { width, height, data };
}

export async function loadGrid(pngBytes: Uint8Array, metaJson: unknown): Promise<Grid | null> {
  const meta = sanitizeGridMeta(metaJson);
  if (!meta) return null;
  const image = await decodeGrayPng(pngBytes);
  if (image.width !== meta.width || image.height !== meta.height) return null;
  return { ...meta, data: image.data };
}

/** Pixel index of a point, or -1 outside the grid. */
export function pixelIndex(grid: GridMeta, point: LngLat): number {
  const [x, y] = toMercator(point);
  const col = Math.floor((x - grid.west) / grid.cell);
  const row = Math.floor((grid.north - y) / grid.cell);
  return col < 0 || row < 0 || col >= grid.width || row >= grid.height ? -1 : row * grid.width + col;
}
