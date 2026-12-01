#!/usr/bin/env node
/**
 * Builds the Île-de-France grocery store list used by the supermarket criterion
 * (see src/lib/supermarkets.ts): every `shop=supermarket`, plus `shop=convenience` stores of a
 * chain (a `brand` tag; independent corner shops are left out).
 *
 * Input: OpenStreetMap (© OpenStreetMap contributors, ODbL), through one Overpass API query,
 * or a saved Overpass JSON response.
 * Usage:
 *   node scripts/build-supermarkets.mjs                 # queries Overpass (one request)
 *   node scripts/build-supermarkets.mjs overpass.json   # uses a saved response
 * Output: src/public/shops/idf.json
 *
 * Format: { v, date, source, names: string[], shops: [lng, lat, name index, kind, …] }
 * kind: 0 = convenience, 1 = supermarket (tag as mapped). Size and price range are derived at
 * runtime from the brand, so the brand table can change without rebuilding this file.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUTPUT = join(ROOT, 'src/public/shops/idf.json');
const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
const QUERY = `[out:json][timeout:180];
area["ISO3166-2"="FR-IDF"][admin_level=4]->.idf;
(
  nwr["shop"="supermarket"](area.idf);
  nwr["shop"="convenience"]["brand"](area.idf);
);
out center tags;`;

/** Not grocery stores one walks into: fuel station shops, click-and-collect drives, frozen food. */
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
const names = [];
const nameIndex = new Map();
const shops = [];
const seen = new Set();
for (const element of json.elements ?? []) {
  const tags = element.tags ?? {};
  const lng = element.lon ?? element.center?.lon;
  const lat = element.lat ?? element.center?.lat;
  if (typeof lng !== 'number' || typeof lat !== 'number') continue;
  if (tags.disused || tags['disused:shop'] || tags.opening_hours === 'closed') continue;
  const label = (tags.brand || tags.name || '').trim().slice(0, 60);
  if (EXCLUDED.test(label)) continue;
  const kind = tags.shop === 'supermarket' ? 1 : 0;
  const x = Math.round(lng * 1e5) / 1e5;
  const y = Math.round(lat * 1e5) / 1e5;
  // The same store mapped as a node and as a building: keep one.
  const key = `${label}|${Math.round(x * 2000)}|${Math.round(y * 2000)}`;
  if (seen.has(key)) continue;
  seen.add(key);
  if (!nameIndex.has(label)) nameIndex.set(label, names.push(label) - 1);
  shops.push(x, y, nameIndex.get(label), kind);
}

const data = {
  v: 1,
  date: (json.osm3s?.timestamp_osm_base ?? new Date().toISOString()).slice(0, 10),
  source: '© OpenStreetMap contributors (ODbL)',
  names,
  shops,
};
mkdirSync(dirname(OUTPUT), { recursive: true });
writeFileSync(OUTPUT, JSON.stringify(data));
console.log(`${data.date}: ${shops.length / 4} stores, ${names.length} names → ${OUTPUT} (${Math.round(JSON.stringify(data).length / 1024)} KB)`);
