/**
 * Road and rail noise (DATA-05): the gradient map shipped with the extension
 * (src/public/noise/idf-lden.png), its decoding, the lookup at a listing, scoring and badge.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { deflateSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { describeReason } from '@/lib/badge';
import type { LngLat } from '@/lib/geo';
import type { Listing } from '@/lib/listing';
import { decodeGrayPng, gridCorners, loadNoiseGrid, noiseAt, QUIET, sanitizeNoiseMeta, toMercator, type NoiseGrid } from '@/lib/noise';
import { DEFAULT_THRESHOLDS, sanitizeProfile, type ListingCriteria } from '@/lib/profile';
import { needsLocation, scoreListing } from '@/lib/scoring';

const DIR = resolve(import.meta.dirname, '../../src/public/noise');
let grid: NoiseGrid;
beforeAll(async () => {
  grid = (await loadNoiseGrid(new Uint8Array(readFileSync(`${DIR}/idf-lden.png`)), JSON.parse(readFileSync(`${DIR}/idf-lden.json`, 'utf8'))))!;
});

/** A tiny grayscale PNG with one filter type per row. */
function png(width: number, rows: number[][], filters: number[]): Uint8Array {
  const raw: number[] = [];
  rows.forEach((row, r) => {
    const f = filters[r]!;
    raw.push(f);
    row.forEach((value, c) => {
      const left = c > 0 ? row[c - 1]! : 0;
      const up = r > 0 ? rows[r - 1]![c]! : 0;
      const upLeft = r > 0 && c > 0 ? rows[r - 1]![c - 1]! : 0;
      const p = left + up - upLeft;
      const paeth = Math.abs(p - left) <= Math.abs(p - up) && Math.abs(p - left) <= Math.abs(p - upLeft) ? left : Math.abs(p - up) <= Math.abs(p - upLeft) ? up : upLeft;
      const predictor = [0, left, up, (left + up) >> 1, paeth][f]!;
      raw.push((value - predictor) & 0xff);
    });
  });
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    new DataView(out.buffer).setUint32(0, data.length);
    out.set([...type].map((ch) => ch.charCodeAt(0)), 4);
    out.set(data, 8);
    return out; // CRC left at zero: the decoder does not check it
  };
  const header = new Uint8Array(13);
  new DataView(header.buffer).setUint32(0, width);
  new DataView(header.buffer).setUint32(4, rows.length);
  header[8] = 8;
  const parts = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(Uint8Array.from(raw))), chunk('IEND', new Uint8Array())];
  const bytes = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const part of parts) {
    bytes.set(part, o);
    o += part.length;
  }
  return bytes;
}

describe('PNG decoding', () => {
  it('decodes every filter type exactly', async () => {
    const rows = [
      [0, 55, 60, 255, 1],
      [70, 75, 1, 0, 65],
      [55, 55, 55, 70, 75],
      [1, 200, 3, 40, 90],
      [75, 0, 75, 0, 75],
    ];
    const image = await decodeGrayPng(png(5, rows, [0, 1, 2, 3, 4]));
    expect(image).toMatchObject({ width: 5, height: 5 });
    expect([...image.data]).toEqual(rows.flat());
  });

  it('rejects other files', async () => {
    await expect(decodeGrayPng(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))).rejects.toThrow('not a PNG');
  });
});

describe('noise map file', () => {
  it('is valid, light, and covers the Grand Paris', () => {
    expect(readFileSync(`${DIR}/idf-lden.png`).length).toBeLessThan(400_000);
    expect(grid.width * grid.height).toBe(grid.data.length);
    const [nw, , se] = gridCorners(grid);
    // Rueil-Malmaison to Champigny, Viry-Châtillon to Argenteuil.
    expect(nw[0]).toBeLessThan(2.16);
    expect(se[0]).toBeGreaterThan(2.55);
    expect(se[1]).toBeLessThan(48.7);
    expect(nw[1]).toBeGreaterThan(48.95);
  });

  it('only holds known values', () => {
    expect(new Set(grid.data)).toEqual(new Set([0, 1, 55, 60, 65, 70, 75]));
  });

  it('rejects broken georeferences', () => {
    expect(sanitizeNoiseMeta(null)).toBeNull();
    expect(sanitizeNoiseMeta({ west: 0, north: 0, cell: 0, width: 1, height: 1 })).toBeNull();
  });
});

describe('noise at a listing', () => {
  const level = (point: LngLat) => {
    const lookup = noiseAt(grid, point);
    return lookup.status === 'found' ? lookup.level : lookup.status;
  };

  it('is loud on the périphérique and the main boulevards', () => {
    expect(level([2.3254, 48.8222])).toBeGreaterThanOrEqual(70); // Porte d'Orléans
    expect(level([2.4085, 48.8636])).toBeGreaterThanOrEqual(70); // Porte de Bagnolet
    expect(level([2.352246, 48.865305])).toBeGreaterThanOrEqual(70); // Bd de Sébastopol
    expect(level([2.347, 48.8585])).toBeGreaterThanOrEqual(65); // Rue de Rivoli
  });

  it('is quiet in parks and side streets', () => {
    expect(level([2.337, 48.8467])).toBe(QUIET); // Jardin du Luxembourg
    expect(level([2.3537, 48.8443])).toBe(QUIET); // Rue des Arènes
  });

  it('has no map outside the Grand Paris', () => {
    expect(level([2.1301, 48.8049])).toBe('outside'); // Versailles
    expect(level([4.8357, 45.764])).toBe('outside'); // Lyon
  });

  it('takes the loudest façade around the point (zones exclude buildings)', () => {
    const tiny: NoiseGrid = { west: 0, north: 30, cell: 10, width: 3, height: 3, data: Uint8Array.from([1, 1, 1, 1, 1, 70, 1, 1, 1]) };
    const [x] = toMercator([0, 0]);
    expect(x).toBe(0);
    // The center pixel (x 10–20, y 10–20 Mercator meters ≈ the origin area) sees the 70 dB pixel next to it.
    const center: LngLat = [(15 / 6378137) * (180 / Math.PI), (15 / 6378137) * (180 / Math.PI)];
    expect(noiseAt(tiny, center)).toEqual({ status: 'found', level: 70 });
  });
});

describe('noise criterion', () => {
  const criteria = (dealBreaker = false): ListingCriteria => ({ noise: { value: 65, dealBreaker, weight: 2 } });
  const context = (c: ListingCriteria) => ({ places: [], zones: [], thresholds: DEFAULT_THRESHOLDS, criteria: c });
  const listing: Listing = { id: 'x', location: { lngLat: [2.35, 48.85], approximate: false, source: 'address' } };

  it('is kept in the profile, with a band as its value', () => {
    expect(sanitizeProfile({ criteria: { noise: { value: 70, dealBreaker: true, weight: 3 } } }).criteria.noise).toEqual({ value: 70, dealBreaker: true, weight: 3 });
    expect(sanitizeProfile({ criteria: { noise: { value: 62, dealBreaker: true, weight: 3 } } }).criteria.noise).toBeUndefined();
  });

  it('needs the listing position', () => {
    expect(needsLocation(context(criteria()))).toBe(true);
  });

  it('is met up to the band accepted, then down to 0 two bands louder', () => {
    const at = (level: number, dealBreaker = false) => scoreListing(listing, context(criteria(dealBreaker)), { noise: { status: 'found', level } });
    expect(at(QUIET)).toMatchObject({ color: 'green', score: 100 });
    expect(at(65)).toMatchObject({ color: 'green', score: 100 });
    expect(at(70)).toMatchObject({ color: 'yellow', score: 50 });
    expect(at(75)).toMatchObject({ color: 'red', score: 0 });
    expect(at(70, true).color).toBe('red');
  });

  it('is skipped where there is no map, never green as a deal-breaker', () => {
    const result = scoreListing({ ...listing, price: 900 }, context({ ...criteria(true), maxPrice: { value: 1000, dealBreaker: false, weight: 2 } }), { noise: { status: 'outside' } });
    expect(result).toMatchObject({ color: 'yellow', score: 100 });
  });

  it('explains the band in the badge', () => {
    const reason = (level: number, dealBreaker = false) => scoreListing(listing, context(criteria(dealBreaker)), { noise: { status: 'found', level } }).reasons[0]!;
    expect(describeReason(reason(60), 'en')).toBe('Traffic noise 60–65 dB (max 70 dB)');
    expect(describeReason(reason(QUIET), 'en')).toBe('Traffic noise below 55 dB (max 70 dB)');
    expect(describeReason(reason(75, true), 'en')).toBe('Traffic noise 75–80 dB, over 70 dB (deal-breaker)');
    expect(describeReason(reason(60), 'fr')).toBe('Bruit routier et ferroviaire 60–65 dB (max 70 dB)');
    const unknown = scoreListing(listing, context(criteria()), { noise: { status: 'outside' } }).reasons[0]!;
    expect(describeReason(unknown, 'en')).toBe('Traffic noise: no map here (Grand Paris only)');
  });
});
