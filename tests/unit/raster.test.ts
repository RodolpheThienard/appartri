import { deflateSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeGrayPng } from '@/lib/raster';
import { needsOuterNoise } from '@/lib/noise';

/** PNG bytes of an 8-bit grayscale image, each row encoded with the given filter. */
function grayPng(pixels: number[][], filters: number[]): Uint8Array {
  const width = pixels[0]!.length;
  const height = pixels.length;
  const rows: number[] = [];
  pixels.forEach((row, y) => {
    const filter = filters[y % filters.length]!;
    rows.push(filter);
    row.forEach((x, c) => {
      const left = c > 0 ? row[c - 1]! : 0;
      const up = y > 0 ? pixels[y - 1]![c]! : 0;
      const upLeft = y > 0 && c > 0 ? pixels[y - 1]![c - 1]! : 0;
      const p = left + up - upLeft;
      const pa = Math.abs(p - left);
      const pb = Math.abs(p - up);
      const pc = Math.abs(p - upLeft);
      const predictor = [0, left, up, (left + up) >> 1, pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft][filter]!;
      rows.push((x - predictor) & 0xff);
    });
  });
  const chunk = (type: string, body: Uint8Array) => {
    const out = new Uint8Array(12 + body.length);
    new DataView(out.buffer).setUint32(0, body.length);
    out.set([...type].map((ch) => ch.charCodeAt(0)), 4);
    out.set(body, 8);
    return out; // CRC left at 0: the decoder does not check it.
  };
  const ihdr = new Uint8Array(13);
  new DataView(ihdr.buffer).setUint32(0, width);
  new DataView(ihdr.buffer).setUint32(4, height);
  ihdr.set([8, 0, 0, 0, 0], 8);
  const parts = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', new Uint8Array(deflateSync(Uint8Array.from(rows)))), chunk('IEND', new Uint8Array())];
  const png = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const part of parts) {
    png.set(part, o);
    o += part.length;
  }
  return png;
}

describe('gradient map decoding', () => {
  it('decodes every PNG row filter exactly', async () => {
    const pixels = Array.from({ length: 12 }, (_, y) => Array.from({ length: 9 }, (_, x) => (x * 37 + y * 91 + ((x * y) % 7) * 29) % 256));
    for (const filters of [[0], [1], [2], [3], [4], [0, 1, 2, 3, 4]]) {
      const image = await decodeGrayPng(grayPng(pixels, filters));
      expect([image.width, image.height]).toEqual([9, 12]);
      expect(Array.from(image.data), `filters ${filters}`).toEqual(pixels.flat());
    }
  });

  it('reads the Île-de-France noise maps only outside the Grand Paris ones', async () => {
    const meta = JSON.parse(readFileSync('website/data/v1/idf/noise-lden.json', 'utf8'));
    const image = await decodeGrayPng(new Uint8Array(readFileSync('website/data/v1/idf/noise-lden.png')));
    const fine = { ...meta, data: image.data };
    // Rue de Rivoli (Paris) is in the Grand Paris map; Fontainebleau is not.
    expect(needsOuterNoise(fine, [2.3522, 48.8566])).toBe(false);
    expect(needsOuterNoise(fine, [2.7, 48.405])).toBe(true);
    expect(needsOuterNoise(null, [2.3522, 48.8566])).toBe(true);
  });
});
