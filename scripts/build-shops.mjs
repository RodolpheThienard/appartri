#!/usr/bin/env node
/**
 * Builds a region's shop file (scripts/lib/regions.mjs, PACK=idf by default) (DATA-20): grocery stores for the supermarket criterion
 * (src/lib/supermarkets.ts) — every `shop=supermarket`, plus `shop=convenience` stores of a chain
 * (a `brand` tag; independent corner shops are left out) — and food shops for the food shop
 * criterion (src/lib/shops.ts): bakeries, greengrocers, butchers, cheese shops, fishmongers,
 * delicatessens, and markets (DATA-22) with the days they are held: OSM `opening_hours`, and in
 * Paris the city's "Marchés découverts" open data (ODbL), which wins where both have the market;
 * and places besides shops (DATA-13, DATA-19, src/lib/amenities.ts): parks (with their size),
 * pharmacies, doctors, sports facilities, public swimming pools, cinemas, libraries, theatres.
 *
 * Input: OpenStreetMap (© OpenStreetMap contributors, ODbL), through one Overpass API query,
 * or a saved Overpass JSON response.
 * Usage:
 *   node scripts/build-shops.mjs                                  # queries Overpass and opendata.paris.fr
 *   node scripts/build-shops.mjs overpass.json[,more.json] paris-markets.json  # uses saved responses
 * Output: website/data/v1/<pack>/shops.json
 *
 * Format (v2): { v, date, source, categories: string[], names: string[], origin: [lng, lat],
 *   pois: [x, y, name index, category index, …], delta: true }, x / y in 1e-5 degrees, x from the
 *   previous shop (shops sorted west to east), y from `origin`.
 * Categories: convenience and supermarket (OSM tag as mapped; size and price range are derived at
 * runtime from the brand, so the brand table can change without rebuilding this file), then the
 * food shops, then markets. Grocery store names are brands; food shops keep their own name.
 * Markets: `markets: [[poi index, days, hours], …]`, days a 7-bit mask (bit 0 Monday … bit 6
 * Sunday, 0 unknown), hours as published (OSM syntax). Parks: `parks: [[poi index, radius m], …]`,
 * the radius of a circle of about the park's size (from its bounding box), distances going to
 * its edge. No names for pharmacies, doctors and sports facilities (smaller file).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { marketDays } from './lib/hours.mjs';
import { OVERPASS_AREA, OVERPASS_SCOPE, PACK, PACK_DIR, REGION } from './lib/regions.mjs';

const OUTPUT = join(PACK_DIR, 'shops.json');
/** Another instance with OVERPASS_URL=… (e.g. https://overpass.kumi.systems/api/interpreter). */
const OVERPASS_URL = process.env.OVERPASS_URL ?? 'https://overpass-api.de/api/interpreter';
const CATEGORIES = ['convenience', 'supermarket', 'greengrocer', 'bakery', 'butcher', 'cheese', 'seafood', 'deli', 'market', 'park', 'pharmacy', 'doctor', 'sport', 'pool', 'cinema', 'library', 'theatre'];
const UNNAMED = new Set(['pharmacy', 'doctor', 'sport'].map((name) => CATEGORIES.indexOf(name)));
const PARK = CATEGORIES.indexOf('park');
/** Parks smaller than this (bounding box, m²) are left out: a few trees, not a park. */
const MIN_PARK_AREA = 2000;
const MARKET = CATEGORIES.indexOf('market');
const PARIS_MARKETS_URL = 'https://opendata.paris.fr/api/explore/v2.1/catalog/datasets/marches-decouverts/exports/json';
const QUERY = `[out:json][timeout:240];
${OVERPASS_AREA}
(
  nwr["shop"="supermarket"]${OVERPASS_SCOPE};
  nwr["shop"="convenience"]["brand"]${OVERPASS_SCOPE};
  nwr["shop"~"^(greengrocer|bakery|butcher|cheese|seafood|deli)$"]${OVERPASS_SCOPE};
  nwr["amenity"="marketplace"]${OVERPASS_SCOPE};
  nwr["leisure"="park"]${OVERPASS_SCOPE};
  nwr["amenity"~"^(pharmacy|doctors|cinema|library|theatre)$"]${OVERPASS_SCOPE};
  nwr["leisure"~"^(sports_centre|fitness_centre)$"]${OVERPASS_SCOPE};
  nwr["leisure"="swimming_pool"]["access"~"^(yes|public)$"]${OVERPASS_SCOPE};
);
out center bb;`;

/** Not grocery stores one walks into: fuel station shops, click-and-collect drives, frozen food (grocery stores only). */
const EXCLUDED = /^(total|totalenergies|esso|avia|bp|eni|shell|agip|dyneff|elan|picard)\b|\bdrive\b/i;

const [inputFile, parisFile] = process.argv.slice(2);

async function load() {
  // Several saved responses (comma-separated): their elements together.
  if (inputFile) return inputFile.split(',').map((file) => JSON.parse(readFileSync(file, 'utf8'))).reduce((all, json) => ({ ...json, elements: [...all.elements, ...json.elements] }), { elements: [] });
  const response = await fetch(OVERPASS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'appartri-build-script' },
    body: new URLSearchParams({ data: QUERY }),
  });
  if (!response.ok) throw new Error(`Overpass: HTTP ${response.status}`);
  return response.json();
}

async function loadParis() {
  if (parisFile) return JSON.parse(readFileSync(parisFile, 'utf8'));
  const response = await fetch(PARIS_MARKETS_URL, { headers: { 'User-Agent': 'appartri-build-script' } });
  if (!response.ok) throw new Error(`opendata.paris.fr: HTTP ${response.status}`);
  return response.json();
}

/** Category of an OSM element (index in CATEGORIES), -1 when not wanted. */
function categoryOf(tags) {
  if (tags.amenity === 'marketplace') return MARKET;
  if (tags.leisure === 'park') return PARK;
  if (tags.amenity === 'doctors') return CATEGORIES.indexOf('doctor');
  if (['pharmacy', 'cinema', 'library', 'theatre'].includes(tags.amenity)) return CATEGORIES.indexOf(tags.amenity);
  if (tags.leisure === 'swimming_pool' || (tags.leisure === 'sports_centre' && /swimming/.test(tags.sport ?? ''))) return CATEGORIES.indexOf('pool');
  if (tags.leisure === 'sports_centre' || tags.leisure === 'fitness_centre') return CATEGORIES.indexOf('sport');
  return CATEGORIES.indexOf(tags.shop);
}

const json = await load();
// Paris market days: Île-de-France only.
const paris = PACK === 'idf' ? await loadParis() : [];
const found = [];
const seen = new Set();
for (const element of json.elements ?? []) {
  const tags = element.tags ?? {};
  // Ways and relations: their center, or the middle of their bounding box.
  const b = element.bounds;
  const lng = element.lon ?? element.center?.lon ?? (b ? (b.minlon + b.maxlon) / 2 : undefined);
  const lat = element.lat ?? element.center?.lat ?? (b ? (b.minlat + b.maxlat) / 2 : undefined);
  if (typeof lng !== 'number' || typeof lat !== 'number') continue;
  if (tags.disused || tags['disused:shop'] || tags.opening_hours === 'closed') continue;
  const category = categoryOf(tags);
  if (category < 0) continue;
  let radius;
  if (category === PARK) {
    // Size from the bounding box (two-thirds of it, parks are rarely rectangles).
    const area = b ? (b.maxlon - b.minlon) * 111_320 * Math.cos((lat * Math.PI) / 180) * (b.maxlat - b.minlat) * 111_320 * (2 / 3) : 0;
    if (area < MIN_PARK_AREA) continue;
    radius = Math.round(Math.sqrt(area / Math.PI));
  }
  const grocery = category <= 1;
  // Grocery stores: the brand (it gives size and price range); food shops: their own name.
  const label = UNNAMED.has(category) ? '' : ((grocery ? tags.brand || tags.name : tags.name || tags.brand) || '').trim().slice(0, 60);
  if (grocery && EXCLUDED.test(label)) continue;
  const x = Math.round(lng * 1e5);
  const y = Math.round(lat * 1e5);
  // The same shop mapped as a node and as a building: keep one.
  const key = `${category}|${label}|${Math.round(x / 50)}|${Math.round(y / 50)}`;
  if (seen.has(key)) continue;
  seen.add(key);
  found.push({ x, y, label, category, ...(radius ? { radius } : {}), ...(category === MARKET ? { days: marketDays(tags.opening_hours), hours: (tags.opening_hours ?? '').slice(0, 120) } : {}) });
}

// Paris markets (food only): the city's days and hours win over OSM's; markets OSM lacks are added.
const FR_DAYS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const OSM_DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const titleCase = (text) => text.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (_, sep, letter) => sep + letter.toUpperCase());
let matched = 0;
let added = 0;
for (const market of Array.isArray(paris) ? paris : []) {
  if (!/^Alimentaire/.test(market.produit ?? '') || !market.geo_point_2d) continue;
  const x = Math.round(market.geo_point_2d.lon * 1e5);
  const y = Math.round(market.geo_point_2d.lat * 1e5);
  const days = FR_DAYS.reduce((mask, day, i) => (market[day] ? mask | (1 << i) : mask), 0);
  // Hours: weekdays, Saturday, Sunday (the city's three time slots).
  const slot = (from, to) => (from && to ? ` ${from}-${to}` : '');
  const groups = [
    [[0, 1, 2, 3, 4], slot(market.h_deb_sem_1, market.h_fin_sem_1)],
    [[5], slot(market.h_deb_sam, market.h_fin_sam)],
    [[6], slot(market.h_deb_dim, market.h_fin_dim)],
  ];
  const hours = groups
    .map(([list, time]) => [list.filter((d) => days & (1 << d)).map((d) => OSM_DAYS[d]).join(','), time])
    .filter(([list]) => list)
    .map(([list, time]) => list + time)
    .join('; ');
  // The same market in OSM: within ~200 m (markets are long; OSM places them anywhere along).
  const near = found
    .filter((s) => s.category === MARKET)
    .map((s) => ({ s, d: Math.hypot((s.x - x) * 0.66, s.y - y) }))
    .filter(({ d }) => d < 180)
    .sort((a, b) => a.d - b.d)[0];
  if (near) {
    Object.assign(near.s, { days, hours, label: near.s.label || titleCase(market.nom_long ?? '') });
    matched++;
  } else {
    found.push({ x, y, label: titleCase(market.nom_long ?? '').slice(0, 60), category: MARKET, days, hours });
    added++;
  }
}

// Sorted west to east, positions from the south-west corner: smaller numbers, smaller file.
found.sort((a, b) => a.x - b.x || a.y - b.y);
const origin = [Math.min(...found.map((s) => s.x)), Math.min(...found.map((s) => s.y))];
const names = [];
const nameIndex = new Map();
const pois = [];
const markets = [];
const parks = [];
let previousX = origin[0];
for (const [i, { x, y, label, category, days, hours, radius }] of found.entries()) {
  if (!nameIndex.has(label)) nameIndex.set(label, names.push(label) - 1);
  // x: from the previous shop (sorted west to east, small numbers); y: from the origin.
  pois.push(x - previousX, y - origin[1], nameIndex.get(label), category);
  previousX = x;
  if (category === MARKET && (days || hours)) markets.push([i, days, hours]);
  if (radius) parks.push([i, radius]);
}

const data = {
  v: 2,
  delta: true,
  date: (json.osm3s?.timestamp_osm_base || new Date().toISOString()).slice(0, 10),
  source: PACK === 'idf' ? '© OpenStreetMap contributors (ODbL); Paris market days: Ville de Paris, Marchés découverts (ODbL)' : '© OpenStreetMap contributors (ODbL)',
  categories: CATEGORIES,
  origin: origin.map((v) => v / 1e5),
  names,
  pois,
  markets,
  parks,
};
mkdirSync(dirname(OUTPUT), { recursive: true });
writeFileSync(OUTPUT, JSON.stringify(data));
const counts = CATEGORIES.map((name, i) => `${name} ${found.filter((s) => s.category === i).length}`).join(', ');
if (PACK === 'idf') console.log(`Paris markets: ${matched} matched in OSM, ${added} added; markets with days: ${markets.filter(([, days]) => days).length} of ${found.filter((s) => s.category === MARKET).length}`);
console.log(`${data.date}: ${found.length} shops (${counts}), ${names.length} names → ${OUTPUT} (${Math.round(JSON.stringify(data).length / 1024)} KB)`);
