/** Minimal 8-bit grayscale PNG writer / reader for the gradient maps (noise, vibe, density); decoded by src/lib/raster.ts. */
import { constants, deflateSync, inflateSync } from 'node:zlib';

function crc32(buffer) {
  let crc = ~0;
  for (const byte of buffer) {
    crc ^= byte;
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}

const chunk = (type, data) => {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
};

/** Filtered rows: filter 0 (none) or 2 (up: rows repeat a lot), the same for every row. */
function filtered(width, height, data, filter) {
  const raw = Buffer.alloc((width + 1) * height);
  for (let row = 0; row < height; row++) {
    raw[row * (width + 1)] = filter;
    for (let col = 0; col < width; col++) {
      const above = filter === 2 && row > 0 ? data[(row - 1) * width + col] : 0;
      raw[row * (width + 1) + 1 + col] = (data[row * width + col] - above) & 0xff;
    }
  }
  return raw;
}

/**
 * `data`: width × height bytes, row by row. Lossless; the smallest of a few encodings is kept
 * (filter none or up, deflate default or run-length): band maps compress best unfiltered.
 */
export function grayPng(width, height, data) {
  let best = null;
  for (const filter of [0, 2]) {
    const raw = filtered(width, height, data, filter);
    for (const strategy of [constants.Z_DEFAULT_STRATEGY, constants.Z_RLE]) {
      const compressed = deflateSync(raw, { level: 9, memLevel: 9, strategy });
      if (!best || compressed.length < best.length) best = compressed;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 0; // grayscale
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', best),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Reads an 8-bit grayscale PNG (any filter): { width, height, data }. */
export function readGrayPng(buffer) {
  let offset = 8;
  let width = 0;
  let height = 0;
  const parts = [];
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('latin1', offset + 4, offset + 8);
    const body = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      if (body[8] !== 8 || body[9] !== 0) throw new Error('not an 8-bit grayscale PNG');
    }
    if (type === 'IDAT') parts.push(body);
    offset += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(parts));
  const data = new Uint8Array(width * height);
  for (let row = 0; row < height; row++) {
    const filter = raw[row * (width + 1)];
    for (let col = 0; col < width; col++) {
      const i = row * width + col;
      const a = col ? data[i - 1] : 0;
      const b = row ? data[i - width] : 0;
      const c = row && col ? data[i - width - 1] : 0;
      let predictor = 0;
      if (filter === 1) predictor = a;
      else if (filter === 2) predictor = b;
      else if (filter === 3) predictor = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        predictor = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      data[i] = (raw[row * (width + 1) + 1 + col] + predictor) & 0xff;
    }
  }
  return { width, height, data };
}

/**
 * Clears (0, "not mapped") the pixels of a coarse grid that a finer grid fully covers with mapped
 * pixels: readers use the fine grid there, the coarse copy would only weigh in the file.
 * Grids: { west, north, cell, width, height, data } in Web Mercator meters.
 */
export function clearCovered(coarse, fine) {
  let cleared = 0;
  for (let row = 0; row < coarse.height; row++) {
    for (let col = 0; col < coarse.width; col++) {
      const x0 = coarse.west + col * coarse.cell;
      const y0 = coarse.north - row * coarse.cell;
      const c0 = Math.floor((x0 - fine.west) / fine.cell);
      const c1 = Math.floor((x0 + coarse.cell - 1e-6 - fine.west) / fine.cell);
      const r0 = Math.floor((fine.north - y0) / fine.cell);
      const r1 = Math.floor((fine.north - (y0 - coarse.cell) - 1e-6) / fine.cell);
      if (c0 < 0 || r0 < 0 || c1 >= fine.width || r1 >= fine.height) continue;
      let covered = true;
      for (let r = r0; r <= r1 && covered; r++) for (let c = c0; c <= c1; c++) if (fine.data[r * fine.width + c] === 0) covered = false;
      if (covered && coarse.data[row * coarse.width + col] !== 0) {
        coarse.data[row * coarse.width + col] = 0;
        cleared++;
      }
    }
  }
  return cleared;
}
