#!/usr/bin/env node
/**
 * Builds the population density map (see src/lib/density.ts): for every ~200 m pixel of
 * Île-de-France, inhabitants per km² within 300 m.
 *
 * Input: INSEE Filosofi 2021, population on a 200 m grid (« Données au carreau de 200 m »,
 * Licence Ouverte), mainland CSV `carreaux_200m_met.csv` from
 * https://www.insee.fr/fr/statistiques/8735162 (Filosofi2021_carreaux_200m_csv.zip, ~90 MB).
 * Cells are named by their south-west corner in ETRS89-LAEA (EPSG:3035), e.g.
 * `CRS3035RES200mN2029400E4259000`; `ind` is their number of inhabitants. Cells without
 * households are absent: no inhabitants.
 * Usage: node scripts/build-density.mjs <carreaux_200m_met.csv>
 * Output: src/public/density/idf.png (8-bit grayscale, Web Mercator) and idf.json.
 *
 * Pixel value: inhabitants per km² ÷ STEP (400), capped at 255.
 */
import { createReadStream, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { fromLaea } from './lib/laea.mjs';
import { grayPng } from './lib/png.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(ROOT, 'src/public/density');
/** Île-de-France, with a margin: south, west, north, east (same box as the vibe map). */
const BOX = [48.1, 1.42, 49.26, 3.58];
/** Ground meters. */
const CELL = 200;
const RADIUS = 300;
const STEP = 400;

const [input] = process.argv.slice(2);
if (!input) {
  console.error('Usage: node scripts/build-density.mjs <carreaux_200m_met.csv>');
  process.exit(1);
}

const A = 6378137;
const mercX = (lng) => (lng * Math.PI * A) / 180;
const mercY = (lat) => A * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));

const [south, west, north, east] = BOX;
const cell = CELL / Math.cos((((south + north) / 2) * Math.PI) / 180);
const minX = Math.floor(mercX(west) / cell) * cell;
const maxY = Math.ceil(mercY(north) / cell) * cell;
const width = Math.ceil((mercX(east) - minX) / cell);
const height = Math.ceil((maxY - mercY(south)) / cell);
const people = new Float64Array(width * height);

const ID = /^CRS3035RES200mN(\d+)E(\d+)$/;
/** Fields of a CSV line; quoted fields may hold commas (`lcog_geo` lists several towns). */
function splitCsv(line) {
  if (!line.includes('"')) return line.split(',');
  const fields = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      fields.push(field);
      field = '';
    } else field += ch;
  }
  fields.push(field);
  return fields;
}
const margin = 0.02; // degrees: cells just outside the box still count for its edge pixels
let cells = 0;
let inhabitants = 0;
let indColumn = -1;
const lines = createInterface({ input: createReadStream(input), crlfDelay: Infinity });
for await (const line of lines) {
  const fields = splitCsv(line);
  if (indColumn < 0) {
    indColumn = fields.indexOf('ind');
    if (indColumn < 0 || fields[0] !== 'idcar_200m') throw new Error('not a Filosofi 200 m CSV');
    continue;
  }
  const id = ID.exec(fields[0]);
  const count = Number(fields[indColumn]);
  if (!id || !(count > 0)) continue;
  // Cell center.
  const [lng, lat] = fromLaea(Number(id[2]) + 100, Number(id[1]) + 100);
  if (lat < south - margin || lat > north + margin || lng < west - margin || lng > east + margin) continue;
  cells++;
  inhabitants += count;
  const x = mercX(lng);
  const y = mercY(lat);
  const radius = RADIUS / Math.cos((lat * Math.PI) / 180); // Mercator meters
  const c0 = Math.max(0, Math.floor((x - radius - minX) / cell));
  const c1 = Math.min(width - 1, Math.floor((x + radius - minX) / cell));
  const r0 = Math.max(0, Math.floor((maxY - y - radius) / cell));
  const r1 = Math.min(height - 1, Math.floor((maxY - y + radius) / cell));
  for (let r = r0; r <= r1; r++) {
    const cy = maxY - (r + 0.5) * cell;
    for (let c = c0; c <= c1; c++) {
      const cx = minX + (c + 0.5) * cell;
      if ((cx - x) ** 2 + (cy - y) ** 2 <= radius ** 2) people[r * width + c] += count;
    }
  }
}

const area = Math.PI * (RADIUS / 1000) ** 2; // km²
const out = Uint8Array.from(people, (n) => Math.min(255, Math.round(n / area / STEP)));
mkdirSync(OUT_DIR, { recursive: true });
const png = grayPng(width, height, out);
writeFileSync(join(OUT_DIR, 'idf.png'), png);
writeFileSync(
  join(OUT_DIR, 'idf.json'),
  JSON.stringify({
    v: 1,
    source: 'INSEE, Filosofi 2021, données carroyées 200 m (Licence Ouverte)',
    coverage: 'Île-de-France',
    radius: RADIUS,
    step: STEP,
    // Web Mercator meters of the grid's west and north edges, and the cell size.
    west: minX,
    north: maxY,
    cell,
    width,
    height,
  }),
);
console.log(
  `density: ${cells} cells, ${Math.round(inhabitants)} inhabitants, ${width}×${height} px, ` +
    `max ${out.reduce((m, v) => Math.max(m, v), 0) * STEP} /km², ${(png.length / 1024).toFixed(0)} KB`,
);
