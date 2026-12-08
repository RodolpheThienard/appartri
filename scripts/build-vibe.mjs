#!/usr/bin/env node
/**
 * Builds the neighborhood vibe map (DATA-18, see src/lib/vibe.ts): for every ~100 m pixel of
 * a region (scripts/lib/regions.mjs, PACK=idf by default), how many bars and how many places to eat lie within 200 m.
 *
 * Input: OpenStreetMap (© OpenStreetMap contributors, ODbL), through one Overpass API query
 * (CSV, ~1.5 MB), or a saved response.
 * Usage:
 *   node scripts/build-vibe.mjs              # queries Overpass (one request)
 *   node scripts/build-vibe.mjs places.csv   # uses a saved response
 * Output: website/data/v1/<pack>/vibe.png and vibe-late.png (8-bit grayscale, Web Mercator, same
 * grid) and vibe.json (georeference).
 *
 * Pixel value: bars step × 16 + places to eat step, where a step is the largest of STEPS not over
 * the count (exact up to 6, then 8, 10, 12, 15, 20, 25, 30, 40, 50: "at least"). Same table as
 * VIBE_STEPS in src/lib/vibe.ts.
 * - bars: amenity=bar, pub, nightclub, biergarten;
 * - places to eat: amenity=restaurant, fast_food, cafe, food_court.
 * vibe-late.png: places open after midnight (any of them, see scripts/lib/hours.mjs; nightclubs
 * always), as a step too.
 * Everything inside the box is counted (the query is by box, not by region): no "not mapped" value.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { opensLate } from './lib/hours.mjs';
import { grayPng } from './lib/png.mjs';
import { PACK_DIR, REGION } from './lib/regions.mjs';

const OUT_DIR = PACK_DIR;
/** Another instance with OVERPASS_URL=… (e.g. https://overpass.kumi.systems/api/interpreter). */
const OVERPASS_URL = process.env.OVERPASS_URL ?? 'https://overpass-api.de/api/interpreter';
/** The region, with a margin: south, west, north, east. */
const BOX = REGION.box;
const QUERY = `[out:csv(::lat,::lon,amenity,opening_hours;false)][timeout:180][bbox:${BOX.join(',')}];
nwr[amenity~"^(bar|pub|nightclub|biergarten|restaurant|fast_food|cafe|food_court)$"];
out center;`;
const BARS = new Set(['bar', 'pub', 'nightclub', 'biergarten']);
/** Ground meters. */
const CELL = 100;
const RADIUS = 200;
const STEPS = [0, 1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50];
const step = (count) => {
  let k = 0;
  while (k + 1 < STEPS.length && STEPS[k + 1] <= count) k++;
  return k;
};

const [inputFile] = process.argv.slice(2);

async function load() {
  if (inputFile) return readFileSync(inputFile, 'utf8');
  const response = await fetch(OVERPASS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'appartri-build-script' },
    body: new URLSearchParams({ data: QUERY }),
  });
  if (!response.ok) throw new Error(`Overpass: HTTP ${response.status}`);
  return response.text();
}

const A = 6378137;
const mercX = (lng) => (lng * Math.PI * A) / 180;
const mercY = (lat) => A * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));

const text = await load();
const places = [];
for (const line of text.split('\n')) {
  const [lat, lng, amenity, hours] = line.split('\t');
  const y = Number(lat);
  const x = Number(lng);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !amenity) continue;
  const kind = amenity.trim();
  places.push({ lat: y, lng: x, bar: BARS.has(kind), late: kind === 'nightclub' || opensLate(hours) });
}
if (places.length < 1000) throw new Error(`only ${places.length} places: wrong input?`);

// A Web Mercator meter is 1/cos(lat) ground meters: scale the cell to keep CELL on the ground.
const [south, west, north, east] = BOX;
const cell = CELL / Math.cos((((south + north) / 2) * Math.PI) / 180);
const minX = Math.floor(mercX(west) / cell) * cell;
const maxY = Math.ceil(mercY(north) / cell) * cell;
const width = Math.ceil((mercX(east) - minX) / cell);
const height = Math.ceil((maxY - mercY(south)) / cell);

const bars = new Uint16Array(width * height);
const food = new Uint16Array(width * height);
const late = new Uint16Array(width * height);
for (const place of places) {
  const x = mercX(place.lng);
  const y = mercY(place.lat);
  const radius = RADIUS / Math.cos((place.lat * Math.PI) / 180); // Mercator meters
  const c0 = Math.max(0, Math.floor((x - radius - minX) / cell));
  const c1 = Math.min(width - 1, Math.floor((x + radius - minX) / cell));
  const r0 = Math.max(0, Math.floor((maxY - y - radius) / cell));
  const r1 = Math.min(height - 1, Math.floor((maxY - y + radius) / cell));
  const counts = place.bar ? bars : food;
  for (let r = r0; r <= r1; r++) {
    const cy = maxY - (r + 0.5) * cell;
    for (let c = c0; c <= c1; c++) {
      const cx = minX + (c + 0.5) * cell;
      if ((cx - x) ** 2 + (cy - y) ** 2 <= radius ** 2) {
        counts[r * width + c]++;
        if (place.late) late[r * width + c]++;
      }
    }
  }
}

const out = new Uint8Array(width * height);
for (let i = 0; i < out.length; i++) out[i] = (step(bars[i]) << 4) | step(food[i]);

mkdirSync(OUT_DIR, { recursive: true });
const png = grayPng(width, height, out);
writeFileSync(join(OUT_DIR, 'vibe.png'), png);
const latePng = grayPng(width, height, Uint8Array.from(late, step));
writeFileSync(join(OUT_DIR, 'vibe-late.png'), latePng);
const meta = {
  v: 1,
  source: '© OpenStreetMap contributors (ODbL)',
  date: new Date().toISOString().slice(0, 10),
  coverage: REGION.name,
  radius: RADIUS,
  // Web Mercator meters of the grid's west and north edges, and the cell size.
  west: minX,
  north: maxY,
  cell,
  width,
  height,
};
writeFileSync(join(OUT_DIR, 'vibe.json'), JSON.stringify(meta));
const busy = out.filter((v) => v > 0).length;
console.log(
  `vibe: ${places.length} places (${places.filter((p) => p.bar).length} bars, ${places.filter((p) => p.late).length} open late), ${width}×${height} px, ` +
    `${busy} pixels with something within ${RADIUS} m, ${(png.length / 1024).toFixed(0)} + ${(latePng.length / 1024).toFixed(0)} KB`,
);
