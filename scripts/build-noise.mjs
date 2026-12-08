#!/usr/bin/env node
/**
 * Builds the road / rail / air noise "gradient maps" used by the noise criterion (see
 * src/lib/noise.ts): grayscale PNGs in Web Mercator where each pixel is the level of its 5 dB band
 * (Lden: 55 … 75; Ln, night: 50 … 70), 1 for "mapped, below the first band" and 0 for "not mapped".
 * A band + 1 (56, 61…) marks a pixel whose loudest source is air traffic.
 *
 * Noise zones are computed outside buildings (buildings are holes) and street canyons are often
 * narrower than a pixel: zones are scanned on a fine grid (5 m) and each output pixel keeps the
 * loudest level it contains (written straight into the output grid: little memory, whatever the
 * area). Readers take the loudest pixel around a point (its façades).
 *
 * Inputs (Licence Ouverte 2.0), unzipped into one directory:
 * - strategic noise maps, 4th round (2022), type A zones, Lden (`_A_LD`, `_A_LDEN`) or Ln (`_A_LN`):
 *   DRIEAT Île-de-France archives for the Métropole du Grand Paris (75, 92, 93, 94 and the Grand
 *   Paris communes of 91 / 95: roads, SNCF, RATP); Cerema per département (77, 78, 91: roads and
 *   SNCF lines not under concession); DDT 95 (all of 95, with the A1 / A16 motorways); DDT 77
 *   (toll motorways);
 * - with --peb: the DGAC airport noise exposure plans (PEB) zones A, B and C (Lden; no night level).
 * - or, with --gpkg, an agglomeration's noise maps as one GeoPackage (Bordeaux Métropole 2024,
 *   opendata.bordeaux-metropole.fr "Cartes du bruit", RGF93 CC45): the roads, railways and
 *   airports contours (`NoiseContours_*InAgglomeration_Lden` / `_Lnight`), industry left out.
 * Coverage: a GeoJSON of the communes mapped (geo.api.gouv.fr contours): 1 inside, 0 outside.
 *
 * Usage: PACK=<pack> node scripts/build-noise.mjs (--input <dir> | --gpkg <file>) --coverage <communes.geojson>
 *          --indicator lden|ln --out <name> [--cell 25] [--peb <dir with peb-za/zb/zc.geojson>]
 *          [--label <coverage label>] [--source <text>] [--under <finer map built before, e.g. noise-lden>]
 * Output: website/data/v1/<pack>/<name>.png + <name>.json (grid georeference): noise-lden, noise-ln,
 * and for Île-de-France noise-outer-lden / noise-outer-ln (50 m, with --under).
 */
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { clearCovered, grayPng, readGrayPng } from './lib/png.mjs';
import { PACK_DIR, REGION } from './lib/regions.mjs';

const OUT_DIR = PACK_DIR;
const { values: args } = parseArgs({
  options: {
    input: { type: 'string' },
    gpkg: { type: 'string' },
    source: { type: 'string', default: 'Cartes de bruit stratégiques 2022 (DRIEAT Île-de-France, Cerema, DDT 77 / 95)' },
    coverage: { type: 'string' },
    indicator: { type: 'string' },
    out: { type: 'string' },
    cell: { type: 'string', default: '25' },
    peb: { type: 'string' },
    label: { type: 'string', default: REGION.name },
    under: { type: 'string' },
  },
});
if (!(args.input || args.gpkg) || !args.coverage || !args.out || !['lden', 'ln'].includes(args.indicator ?? '')) {
  console.error('Usage: node scripts/build-noise.mjs --input <dir> --coverage <communes.geojson> --indicator lden|ln --out <name> [--cell 25] [--peb <dir>]');
  process.exit(1);
}
const NIGHT = args.indicator === 'ln';
const CELL = Number(args.cell) || 25;
/** Fine grid the zones are scanned on, in ground meters (a divisor of CELL). */
const FINE = 5;
const SCALE = Math.round(CELL / FINE);
const LEVELS = new Set(NIGHT ? [50, 55, 60, 65, 70] : [55, 60, 65, 70, 75]);
/** Layers of the indicator, type A only (type C: industrial zones, not used). */
const LAYER = NIGHT ? /^[NL]_BRUIT_ZBR_.*_A_LN(_.*)?\.shp$/i : /^[NL]_BRUIT_ZBR_.*_A_LD(EN)?(_.*)?\.shp$/i;

// ---- Projections --------------------------------------------------------------------------
// Lambert conformal conic (GRS80) → WGS84: Lambert-93 (EPSG:2154), and the conic conformal zones
// CC42 … CC50 (EPSG:3942 … 3950) of local maps.
const A = 6378137;
const E = Math.sqrt(0.00669438002290);
const deg = (d) => (d * Math.PI) / 180;
function lccParams(lat1, lat2, lat0, lng0, x0, y0) {
  const [phi1, phi2, phi0] = [deg(lat1), deg(lat2), deg(lat0)];
  const m = (phi) => Math.cos(phi) / Math.sqrt(1 - E * E * Math.sin(phi) ** 2);
  const t = (phi) => Math.tan(Math.PI / 4 - phi / 2) / ((1 - E * Math.sin(phi)) / (1 + E * Math.sin(phi))) ** (E / 2);
  const n = (Math.log(m(phi1)) - Math.log(m(phi2))) / (Math.log(t(phi1)) - Math.log(t(phi2)));
  const F = m(phi1) / (n * t(phi1) ** n);
  const rho0 = A * F * t(phi0) ** n;
  return { n, F, rho0, lambda0: deg(lng0), x0, y0 };
}
const LAMBERT = lccParams(44, 49, 46.5, 3, 700000, 6600000);
/** CC zone (42 … 50): parallels at zone ∓ 0.75°. */
const ccParams = (zone) => lccParams(zone - 0.75, zone + 0.75, zone, 3, 1700000, (zone - 41) * 1000000 + 200000);

function lccToLngLat(x, y, params) {
  const { n, F, rho0, lambda0, x0, y0 } = params;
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
const lambert93ToLngLat = (x, y) => lccToLngLat(x, y, LAMBERT);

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

/**
 * Polygons of a GeoPackage geometry (header, then WKB: Polygon, MultiPolygon, with or without
 * Z / M), as lists of rings, flat [x, y, x, y…] arrays in source coordinates.
 */
function gpkgPolygons(blob) {
  const b = Buffer.from(blob);
  if (b.toString('latin1', 0, 2) !== 'GP') return [];
  const envelope = [0, 32, 48, 48, 64][(b[3] >> 1) & 7] ?? 0;
  let o = 8 + envelope;
  const polygons = [];
  const read = () => {
    const little = b[o] === 1;
    o += 1;
    const u32 = () => {
      const v = little ? b.readUInt32LE(o) : b.readUInt32BE(o);
      o += 4;
      return v;
    };
    const f64 = () => {
      const v = little ? b.readDoubleLE(o) : b.readDoubleBE(o);
      o += 8;
      return v;
    };
    const code = u32();
    // ISO (1003, 2003, 3003) or EWKB-style flags for Z / M.
    const type = (code & 0xffff) % 1000;
    const iso = Math.floor((code & 0xffff) / 1000);
    const dims = 2 + (iso === 1 || iso === 2 ? 1 : iso === 3 ? 2 : 0) + (code & 0x80000000 ? 1 : 0) + (code & 0x40000000 ? 1 : 0);
    if (type === 3) {
      const rings = [];
      for (let r = u32(); r > 0; r--) {
        const count = u32();
        const ring = new Float64Array(count * 2);
        for (let k = 0; k < count; k++) {
          ring[2 * k] = f64();
          ring[2 * k + 1] = f64();
          o += 8 * (dims - 2);
        }
        rings.push(ring);
      }
      polygons.push(rings);
    } else if (type === 6) {
      for (let p = u32(); p > 0; p--) read();
    } else throw new Error(`Unsupported WKB geometry type ${code}`);
  };
  read();
  return polygons;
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
const communes = JSON.parse(readFileSync(args.coverage, 'utf8')).features;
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
const midLat = 2 * Math.atan(Math.exp((minY + maxY) / 2 / A)) - Math.PI / 2;
const outCell = CELL / Math.cos(midLat);
minX = Math.floor(minX / outCell) * outCell - outCell;
maxY = Math.ceil(maxY / outCell) * outCell + outCell;
const outWidth = Math.ceil((maxX - minX) / outCell) + 2;
const outHeight = Math.ceil((maxY - minY) / outCell) + 2;
const out = new Uint8Array(outWidth * outHeight);
// Fine grid: SCALE × SCALE fine cells per output pixel (scanned, never stored).
const cell = outCell / SCALE;
const width = outWidth * SCALE;
const height = outHeight * SCALE;
console.log(`grid ${outWidth} × ${outHeight} (${CELL} m pixels, scanned at ${FINE} m)`);

/** Even-odd scanline fill of a polygon (rings in Mercator meters) on the fine grid, each output pixel keeping its max. */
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
    const outRow = Math.floor(row / SCALE) * outWidth;
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const from = Math.max(0, Math.ceil(xs[k] - 0.5));
      const to = Math.min(width - 1, Math.floor(xs[k + 1] - 0.5));
      if (to < from) continue;
      for (let col = Math.floor(from / SCALE); col <= Math.floor(to / SCALE); col++) {
        const o = outRow + col;
        if (out[o] < value) out[o] = value;
      }
    }
  }
}

// Coverage first: 1 = mapped.
for (const rings of coverageRings) fill(rings, 1);

const fromLambert = (ring) => {
  const points = [];
  for (let k = 0; k < ring.length; k += 2) points.push(toMercator(lambert93ToLngLat(ring[k], ring[k + 1])));
  return points;
};
/**
 * Band of a zone, from its `legende` field: the lower bound in dB ("55"), or the COVADIS class code
 * some producers use (SANEF motorways in 95): 01 50–55, 02 55–60, 03 60–65, 04 65–70, 05 70–75,
 * 06 > 70 (Ln), 07 > 75 (Lden).
 */
const CLASS_CODES = { '01': 50, '02': 55, '03': 60, '04': 65, '05': 70, '06': 70, '07': 75 };
const levelOf = (row) => {
  const legende = (row?.legende ?? '').trim();
  return CLASS_CODES[legende] ?? Number(legende);
};

// Noise zones: type A, the indicator's layers, every source.
const layers = args.input ? findFiles(args.input, (name) => LAYER.test(name)) : [];
let zones = 0;
for (const shp of layers) {
  const prj = (() => {
    try {
      return readFileSync(shp.replace(/\.shp$/i, '.prj'), 'latin1');
    } catch {
      return '';
    }
  })();
  if (prj && !/lambert|2154|RGF93_Lambert/i.test(prj)) {
    console.warn(`skipped (not Lambert-93): ${shp}`);
    continue;
  }
  const rows = readDbf(shp.replace(/\.shp$/i, '.dbf'));
  let i = 0;
  let kept = 0;
  for (const rings of readPolygons(shp)) {
    const level = levelOf(rows[i++]);
    if (!LEVELS.has(level) || rings.length === 0) continue;
    fill(rings.map(fromLambert), level);
    kept++;
  }
  zones += kept;
  console.log(`${shp.split('/').pop()}: ${kept} / ${i} zones`);
}

// An agglomeration's GeoPackage: roads, railways and airports (air: band + 1).
if (args.gpkg) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(args.gpkg, { readOnly: true });
  const tables = db.prepare("SELECT table_name, srs_id FROM gpkg_contents WHERE data_type = 'features'").all();
  const wanted = new RegExp(`^noisecontours_(roads|railways|airports)inagglomeration_${NIGHT ? 'lnight' : 'lden'}$`, 'i');
  for (const { table_name: table, srs_id: srs } of tables) {
    if (!wanted.test(table)) continue;
    const params = srs === 2154 ? LAMBERT : srs >= 3942 && srs <= 3950 ? ccParams(srs - 3900) : null;
    if (!params) throw new Error(`${table}: unsupported projection EPSG:${srs}`);
    const air = /airports/i.test(table);
    const columns = db.prepare(`PRAGMA table_info("${table}")`).all().map((c) => c.name);
    const geomColumn = db.prepare('SELECT column_name FROM gpkg_geometry_columns WHERE table_name = ?').get(table).column_name;
    let kept = 0;
    let total = 0;
    for (const row of db.prepare(`SELECT "${geomColumn}" AS geom, category FROM "${table}"`).iterate()) {
      total++;
      // Lden5559 → 55, LdenGreaterThan75 → 75, Lnight5054 → 50, LnightGreaterThan70 → 70.
      const match = /^L(?:den|night)(?:GreaterThan)?(\d\d)/i.exec(String(row.category ?? ''));
      const level = match ? Number(match[1]) : NaN;
      if (!LEVELS.has(level)) continue;
      for (const rings of gpkgPolygons(row.geom)) {
        fill(rings.map((ring) => {
          const points = [];
          for (let k = 0; k < ring.length; k += 2) points.push(toMercator(lccToLngLat(ring[k], ring[k + 1], params)));
          return points;
        }), air ? level + 1 : level);
      }
      kept++;
    }
    zones += kept;
    console.log(`${table}: ${kept} / ${total} zones${columns.includes('category') ? '' : ' (no category column)'}`);
  }
}

// Airports (Lden only): PEB zones A, B, C. A zone's band is its outer Lden limit (INDLDENEXT:
// zone B of Orly 65 → 65, of Le Bourget 62 → 60, zone C of Lognes 54 → none); plans older than
// 2002 give a psophic index instead (96, 89, 84…): their band comes from the zone letter
// (A 70, B 60, C 55). Band + 1 marks air traffic.
if (args.peb && !NIGHT) {
  const LETTER_BANDS = { A: 70, B: 60, C: 55 };
  // Lden limits since the 2002 decree; earlier plans give a psophic index (72 to 96).
  const bandOf = (zone, outer, date) => {
    const lden = Number(String(date ?? '').slice(0, 4)) >= 2002 && outer >= 50 && outer <= 75;
    return lden ? [...LEVELS].filter((level) => level <= outer).at(-1) : LETTER_BANDS[zone];
  };
  for (const zone of Object.keys(LETTER_BANDS)) {
    const features = JSON.parse(readFileSync(join(args.peb, `peb-z${zone.toLowerCase()}.geojson`), 'utf8')).features;
    let kept = 0;
    for (const feature of features) {
      const g = feature.geometry;
      const band = bandOf(zone, Number(feature.properties?.INDLDENEXT), feature.properties?.DATE_ARRET);
      if (!g || !band) continue;
      const polygons = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
      for (const rings of polygons) {
        const mercator = rings.map((ring) => ring.map(([x, y]) => toMercator(lambert93ToLngLat(x, y))));
        // Only zones over the grid.
        const xs = mercator[0].map(([x]) => x);
        const ys = mercator[0].map(([, y]) => y);
        if (Math.max(...xs) < minX || Math.min(...xs) > minX + outWidth * outCell || Math.min(...ys) > maxY || Math.max(...ys) < maxY - outHeight * outCell) continue;
        fill(mercator, band + 1);
        kept++;
      }
    }
    console.log(`PEB zone ${zone}: ${kept} polygons`);
  }
}

// The finer map drawn over this one (--under idf-lden): its pixels are read first, cleared here.
if (args.under) {
  const fine = { ...JSON.parse(readFileSync(join(OUT_DIR, `${args.under}.json`), 'utf8')), ...readGrayPng(readFileSync(join(OUT_DIR, `${args.under}.png`))) };
  console.log(`${clearCovered({ west: minX, north: maxY, cell: outCell, width: outWidth, height: outHeight, data: out }, fine)} pixels left to ${args.under}`);
}

const png = grayPng(outWidth, outHeight, out);
mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(join(OUT_DIR, `${args.out}.png`), png);
const meta = {
  v: 1,
  indicator: NIGHT ? 'Ln' : 'Lden',
  source: `${args.source}${args.peb && !NIGHT ? ' and DGAC noise exposure plans' : ''}, Licence Ouverte 2.0`,
  coverage: args.label,
  // Web Mercator meters of the grid's west and north edges, and the cell size.
  west: minX,
  north: maxY,
  cell: outCell,
  width: outWidth,
  height: outHeight,
};
writeFileSync(join(OUT_DIR, `${args.out}.json`), JSON.stringify(meta));
const histogram = {};
for (const v of out) histogram[v] = (histogram[v] ?? 0) + 1;
console.log(`${zones} zones → ${args.out}.png ${Math.round(png.length / 1024)} KB, values ${JSON.stringify(histogram)}`);
