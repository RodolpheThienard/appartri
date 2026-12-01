#!/usr/bin/env node
/**
 * Builds the Île-de-France shop file (DATA-20): grocery stores for the supermarket criterion
 * (src/lib/supermarkets.ts) — every `shop=supermarket`, plus `shop=convenience` stores of a chain
 * (a `brand` tag; independent corner shops are left out) — and food shops for the food shop
 * criterion (src/lib/shops.ts): bakeries, greengrocers, butchers, cheese shops, fishmongers,
 * delicatessens.
 *
 * Input: OpenStreetMap (© OpenStreetMap contributors, ODbL), through one Overpass API query,
 * or a saved Overpass JSON response.
 * Usage:
 *   node scripts/build-shops.mjs                 # queries Overpass (one request)
 *   node scripts/build-shops.mjs overpass.json   # uses a saved response
 * Output: src/public/shops/idf.json
 *
 * Format (v2): { v, date, source, categories: string[], names: string[], origin: [lng, lat],
 *   pois: [x, y, name index, category index, …] }, x / y in 1e-5 degrees from `origin`.
 * Categories: convenience and supermarket (OSM tag as mapped; size and price range are derived at
 * runtime from the brand, so the brand table can change without rebuilding this file), then the
 * food shops. Grocery store names are brands; food shops keep their own name.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUTPUT = join(ROOT, 'src/public/shops/idf.json');
const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
const CATEGORIES = ['convenience', 'supermarket', 'greengrocer', 'bakery', 'butcher', 'cheese', 'seafood', 'deli'];
const QUERY = `[out:json][timeout:240];
area["ISO3166-2"="FR-IDF"][admin_level=4]->.idf;
(
  nwr["shop"="supermarket"](area.idf);
  nwr["shop"="convenience"]["brand"](area.idf);
  nwr["shop"~"^(greengrocer|bakery|butcher|cheese|seafood|deli)$"](area.idf);
);
out center tags;`;

/** Not grocery stores one walks into: fuel station shops, click-and-collect drives, frozen food (grocery stores only). */
const EXCLUDED = /^(total|totalenergies|esso|avia|bp|eni|shell|agip|dyneff|elan|picard)\b|\bdrive\b/i;

const [inputFile] = process.argv.slice(2);

async function load() {
  if (inputFile) return JSON.parse(readFileSync(inputFile, 'utf8'));
  const response = await fetch(OVERPASS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'appartri-build-script' },
    body: new URLSearchParams({ data: QUERY }),
  });
  if (!response.ok) throw new Error(`Overpass: HTTP ${response.status}`);
  return response.json();
}

const json = await load();
const found = [];
const seen = new Set();
for (const element of json.elements ?? []) {
  const tags = element.tags ?? {};
  const lng = element.lon ?? element.center?.lon;
  const lat = element.lat ?? element.center?.lat;
  if (typeof lng !== 'number' || typeof lat !== 'number') continue;
  if (tags.disused || tags['disused:shop'] || tags.opening_hours === 'closed') continue;
  const category = CATEGORIES.indexOf(tags.shop);
  if (category < 0) continue;
  const grocery = category <= 1;
  // Grocery stores: the brand (it gives size and price range); food shops: their own name.
  const label = ((grocery ? tags.brand || tags.name : tags.name || tags.brand) || '').trim().slice(0, 60);
  if (grocery && EXCLUDED.test(label)) continue;
  const x = Math.round(lng * 1e5);
  const y = Math.round(lat * 1e5);
  // The same shop mapped as a node and as a building: keep one.
  const key = `${category}|${label}|${Math.round(x / 50)}|${Math.round(y / 50)}`;
  if (seen.has(key)) continue;
  seen.add(key);
  found.push({ x, y, label, category });
}

// Sorted west to east, positions from the south-west corner: smaller numbers, smaller file.
found.sort((a, b) => a.x - b.x || a.y - b.y);
const origin = [Math.min(...found.map((s) => s.x)), Math.min(...found.map((s) => s.y))];
const names = [];
const nameIndex = new Map();
const pois = [];
for (const { x, y, label, category } of found) {
  if (!nameIndex.has(label)) nameIndex.set(label, names.push(label) - 1);
  pois.push(x - origin[0], y - origin[1], nameIndex.get(label), category);
}

const data = {
  v: 2,
  date: (json.osm3s?.timestamp_osm_base ?? new Date().toISOString()).slice(0, 10),
  source: '© OpenStreetMap contributors (ODbL)',
  categories: CATEGORIES,
  origin: origin.map((v) => v / 1e5),
  names,
  pois,
};
mkdirSync(dirname(OUTPUT), { recursive: true });
writeFileSync(OUTPUT, JSON.stringify(data));
const counts = CATEGORIES.map((name, i) => `${name} ${found.filter((s) => s.category === i).length}`).join(', ');
console.log(`${data.date}: ${found.length} shops (${counts}), ${names.length} names → ${OUTPUT} (${Math.round(JSON.stringify(data).length / 1024)} KB)`);
