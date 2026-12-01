#!/usr/bin/env node
/**
 * Builds the road / rail noise "gradient map" of the Grand Paris used by the noise criterion
 * (see src/lib/noise.ts): a grayscale PNG in Web Mercator where each pixel is the Lden level of
 * its 5 dB band (55, 60, 65, 70, 75), 1 for "mapped, below 55 dB" and 0 for "not mapped".
 *
 * Noise zones are computed outside buildings (buildings are holes) and street canyons are often
 * narrower than a pixel: zones are drawn on a fine grid (5 m), and each output pixel keeps the
 * loudest level it contains. Readers take the loudest pixel around a point (its façades).
 *
 * Input: the strategic noise maps (cartes de bruit stratégiques, 4th round, 2022) published by
 * the DRIEAT Île-de-France on data.gouv.fr (Licence Ouverte 2.0), unzipped: one archive per
 * département (75, 92, 93, 94, and the Grand Paris communes of 91 and 95). Type A zones, Lden
 * indicator, of roads (R, A04), SNCF railways and RATP lines. Coverage: the communes of the
 * Métropole du Grand Paris (geo.api.gouv.fr GeoJSON contours).
 *
 * Usage: node scripts/build-noise.mjs <unzipped dir> <communes.geojson> [cell meters, default 25]
 * Output: src/public/noise/idf-lden.png + idf-lden.json (grid georeference)
 */
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(ROOT, 'src/public/noise');
const [inputDir, communesFile, cellArg] = process.argv.slice(2);
if (!inputDir || !communesFile) {
  console.error('Usage: node scripts/build-noise.mjs <unzipped dir> <communes.geojson> [cell meters]');
  process.exit(1);
}
const CELL = Number(cellArg) || 25;
/** Fine grid the zones are drawn on, in ground meters (a divisor of CELL). */
const FINE = 5;
const SCALE = Math.round(CELL / FINE);
const LEVELS = new Set([55, 60, 65, 70, 75]);

// ---- Projections --------------------------------------------------------------------------
// Lambert-93 (EPSG:2154) → WGS84, inverse Lambert conformal conic (GRS80).
const A = 6378137;
const E = Math.sqrt(0.00669438002290);
const LAMBERT = (() => {
  const phi1 = (44 * Math.PI) / 180;
  const phi2 = (49 * Math.PI) / 180;
  const phi0 = (46.5 * Math.PI) / 180;
  const m = (phi) => Math.cos(phi) / Math.sqrt(1 - E * E * Math.sin(phi) ** 2);
  const t = (phi) => Math.tan(Math.PI / 4 - phi / 2) / ((1 - E * Math.sin(phi)) / (1 + E * Math.sin(phi))) ** (E / 2);
  const n = (Math.log(m(phi1)) - Math.log(m(phi2))) / (Math.log(t(phi1)) - Math.log(t(phi2)));
  const F = m(phi1) / (n * t(phi1) ** n);
  const rho0 = A * F * t(phi0) ** n;
  return { n, F, rho0, lambda0: (3 * Math.PI) / 180, x0: 700000, y0: 6600000 };
})();

function lambert93ToLngLat(x, y) {
  const { n, F, rho0, lambda0, x0, y0 } = LAMBERT;
  const dx = x - x0;
  const dy = rho0 - (y - y0);
  const rho = Math.sign(n) * Math.hypot(dx, dy);
  const theta = Math.atan2(dx, dy);
  const t = (rho / (A * F)) ** (1 / n);
  let phi = Math.PI / 2 - 2 * Math.atan(t);
  for (let i = 0; i < 8; i++) {
    const es = E * Math.sin(phi);
    phi = Math.PI / 2 - 2 * Math.atan(t * ((1 - es) / (1 + es)) ** (E / 2));
  }
  return [((theta / n + lambda0) * 180) / Math.PI, (phi * 180) / Math.PI];
}

// WGS84 → Web Mercator meters (EPSG:3857).
const toMercator = ([lng, lat]) => [
  (lng * Math.PI * A) / 180,
  A * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)),
];

// ---- Shapefile reading (polygons, type 5) + dBase attributes --------------------------------
function readDbf(path) {
  const b = readFileSync(path);
  const count = b.readUInt32LE(4);
  const headerLength = b.readUInt16LE(8);
  const recordLength = b.readUInt16LE(10);
  const fields = [];
  for (let o = 32; b[o] !== 0x0d; o += 32) fields.push({ name: b.toString('latin1', o, o + 11).replace(/\0.*$/, '').toLowerCase(), length: b[o + 16] });
  const rows = [];
  for (let i = 0; i < count; i++) {
    let p = headerLength + i * recordLength + 1;
    const row = {};
    for (const field of fields) {
      row[field.name] = b.toString('latin1', p, p + field.length).trim();
      p += field.length;
    }
    rows.push(row);
  }
  return rows;
}

/** Rings of each record (in file order), as flat [x, y, x, y…] arrays in source coordinates. */
function* readPolygons(path) {
  const b = readFileSync(path);
  let o = 100;
  while (o < b.length) {
    const contentLength = b.readInt32BE(o + 4) * 2;
    const start = o + 8;
    const type = b.readInt32LE(start);
    if (type === 5 || type === 15 || type === 25) {
      const numParts = b.readInt32LE(start + 36);
      const numPoints = b.readInt32LE(start + 40);
      const parts = [];
      for (let i = 0; i < numParts; i++) parts.push(b.readInt32LE(start + 44 + i * 4));
      const pointsAt = start + 44 + numParts * 4;
      const rings = parts.map((from, i) => {
        const to = i + 1 < numParts ? parts[i + 1] : numPoints;
        const ring = new Float64Array((to - from) * 2);
        for (let k = from; k < to; k++) {
          ring[(k - from) * 2] = b.readDoubleLE(pointsAt + k * 16);
          ring[(k - from) * 2 + 1] = b.readDoubleLE(pointsAt + k * 16 + 8);
        }
        return ring;
      });
      yield rings;
    } else yield [];
    o = start + contentLength;
  }
}

function findFiles(dir, test, found = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) findFiles(path, test, found);
    else if (test(name)) found.push(path);
  }
  return found;
}

// ---- Grid ------------------------------------------------------------------------------------
const communes = JSON.parse(readFileSync(communesFile, 'utf8')).features;
const coverageRings = communes.flatMap((feature) => {
  const g = feature.geometry;
  const polygons = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  return polygons.map((rings) => rings.map((ring) => ring.map(toMercator)));
});
let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
for (const rings of coverageRings) {
  for (const [x, y] of rings[0]) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
}
// A Web Mercator meter is 1/cos(lat) ground meters: scale the cell to keep CELL on the ground.
const midLat = (2 * Math.atan(Math.exp((minY + maxY) / 2 / A)) - Math.PI / 2);
const outCell = CELL / Math.cos(midLat);
minX = Math.floor(minX / outCell) * outCell - outCell;
maxY = Math.ceil(maxY / outCell) * outCell + outCell;
const outWidth = Math.ceil((maxX - minX) / outCell) + 2;
const outHeight = Math.ceil((maxY - minY) / outCell) + 2;
// Fine grid: SCALE × SCALE fine cells per output pixel.
const cell = outCell / SCALE;
const width = outWidth * SCALE;
const height = outHeight * SCALE;
const grid = new Uint8Array(width * height);
console.log(`grid ${outWidth} × ${outHeight} (${CELL} m pixels, drawn at ${FINE} m)`);

/** Even-odd scanline fill of a polygon (rings in Mercator meters), keeping the max value. */
function fill(rings, value) {
  const edges = [];
  let top = Infinity;
  let bottom = -Infinity;
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const [x1, y1] = ring[i];
      const [x2, y2] = ring[(i + 1) % ring.length];
      // Rows count downward from the north edge.
      const r1 = (maxY - y1) / cell;
      const r2 = (maxY - y2) / cell;
      if (r1 === r2) continue;
      edges.push([(x1 - minX) / cell, r1, (x2 - minX) / cell, r2]);
      top = Math.min(top, r1, r2);
      bottom = Math.max(bottom, r1, r2);
    }
  }
  const rowTop = Math.max(0, Math.ceil(top - 0.5));
  const rowBottom = Math.min(height - 1, Math.floor(bottom - 0.5));
  const xs = [];
  for (let row = rowTop; row <= rowBottom; row++) {
    const y = row + 0.5;
    xs.length = 0;
    for (const [x1, r1, x2, r2] of edges) {
      if ((r1 <= y && r2 > y) || (r2 <= y && r1 > y)) xs.push(x1 + ((y - r1) / (r2 - r1)) * (x2 - x1));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const from = Math.max(0, Math.ceil(xs[k] - 0.5));
      const to = Math.min(width - 1, Math.floor(xs[k + 1] - 0.5));
      for (let col = from; col <= to; col++) {
        const i = row * width + col;
        if (grid[i] < value) grid[i] = value;
      }
    }
  }
}

// Coverage first: 1 = mapped (the communes of the Métropole du Grand Paris).
for (const rings of coverageRings) fill(rings, 1);

// Noise zones: type A, Lden, every source.
const layers = findFiles(inputDir, (name) => /^N_BRUIT_ZBR_INFRA_.*_A_LD_S_\d+\.shp$/i.test(name));
let zones = 0;
for (const shp of layers) {
  const rows = readDbf(shp.replace(/\.shp$/i, '.dbf'));
  let i = 0;
  for (const rings of readPolygons(shp)) {
    const level = Number(rows[i++]?.legende);
    if (!LEVELS.has(level) || rings.length === 0) continue;
    const mercator = rings.map((ring) => {
      const points = [];
      for (let k = 0; k < ring.length; k += 2) points.push(toMercator(lambert93ToLngLat(ring[k], ring[k + 1])));
      return points;
    });
    fill(mercator, level);
    zones++;
  }
  console.log(`${shp.split('/').pop()}: ${i} records`);
}

// ---- Loudest fine cell per output pixel ------------------------------------------------------
const out = new Uint8Array(outWidth * outHeight);
for (let row = 0; row < height; row++) {
  const outRow = Math.floor(row / SCALE) * outWidth;
  for (let col = 0; col < width; col++) {
    const v = grid[row * width + col];
    const o = outRow + Math.floor(col / SCALE);
    if (out[o] < v) out[o] = v;
  }
}

// ---- PNG (8-bit grayscale, filter "up" per row) ----------------------------------------------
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
const raw = Buffer.alloc((outWidth + 1) * outHeight);
for (let row = 0; row < outHeight; row++) {
  raw[row * (outWidth + 1)] = 2; // "up" filter: rows repeat a lot
  for (let col = 0; col < outWidth; col++) {
    const above = row > 0 ? out[(row - 1) * outWidth + col] : 0;
    raw[row * (outWidth + 1) + 1 + col] = (out[row * outWidth + col] - above) & 0xff;
  }
}
const header = Buffer.alloc(13);
header.writeUInt32BE(outWidth, 0);
header.writeUInt32BE(outHeight, 4);
header[8] = 8; // bit depth
header[9] = 0; // grayscale
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', header),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(join(OUT_DIR, 'idf-lden.png'), png);
const meta = {
  v: 1,
  indicator: 'Lden',
  source: 'Cartes de bruit stratégiques 2022, DRIEAT Île-de-France (Licence Ouverte 2.0)',
  coverage: 'Métropole du Grand Paris',
  // Web Mercator meters of the grid's west and north edges, and the cell size.
  west: minX,
  north: maxY,
  cell: outCell,
  width: outWidth,
  height: outHeight,
};
writeFileSync(join(OUT_DIR, 'idf-lden.json'), JSON.stringify(meta));
const histogram = {};
for (const v of out) histogram[v] = (histogram[v] ?? 0) + 1;
console.log(`${zones} zones → idf-lden.png ${Math.round(png.length / 1024)} KB, values ${JSON.stringify(histogram)}`);
