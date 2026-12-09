#!/usr/bin/env node
/**
 * Builds a region's rail network (scripts/lib/regions.mjs, PACK=idf by default) used to estimate
 * public transport times without an API key (see src/lib/transit.ts): metro, RER, Transilien /
 * TER trains, tram, cable car and funicular; Bordeaux: tram, TER, river shuttle and buses. Paris
 * buses are left out (tens of thousands of stops: too heavy).
 *
 * Input: unzipped GTFS feeds (comma-separated), e.g.
 *   idf: the IDFM GTFS, https://eu.ftp.opendatasoft.com/stif/GTFS/IDFM-gtfs.zip (~150 MB, ~1.3 GB unzipped)
 *   bordeaux: the TBM GTFS (transport.data.gouv.fr, "Réseau urbain et scolaire TBM", ~26 MB)
 *     and the SNCF TER one ("Réseau SNCF TGV, Intercités et TER", ~6 MB)
 * Usage:
 *   PACK=<pack> node scripts/build-transit-network.mjs <GTFS dir>[,<GTFS dir>…] [YYYYMMDD weekday]
 * Output: website/data/v1/<pack>/transit.json. Lines with a station line id (regions.mjs `lineId`)
 * are named by it, so the settings map draws them in their colors. Regions with `stopSearch`
 * (outside Île-de-France, whose stops come from the IDFM API) also get stops.json: each stop's
 * name, position and modes, for the stop search of the settings page.
 *
 * Model, for one weekday morning (7:00–9:30):
 * - stations: GTFS parent stations (stop areas) of the stops served by the lines kept;
 * - lines: one per route and direction, with the average wait at each station where it can
 *   be boarded (half the time between departures, capped) and the median ride time between
 *   consecutive stops of its trips.
 */
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { PACK_DIR, REGION } from './lib/regions.mjs';

const OUTPUT = join(PACK_DIR, 'transit.json');
const STOPS_OUTPUT = join(PACK_DIR, 'stops.json');
/** GTFS route type → stop search mode (src/lib/search.ts). */
const STOP_MODES = { 0: 'tram', 1: 'metro', 2: 'rail', 3: 'bus', 4: 'boat', 6: 'cableway', 7: 'cableway' };
/** Stops of the same name closer than this (m) are one result. */
const SAME_STOP = 400;

/** GTFS route types kept (idf: tram, metro, rail, cable car, funicular). */
const RAIL_TYPES = new Set(REGION.routeTypes);
const WINDOW_START = 7 * 3600;
const WINDOW_END = 9.5 * 3600;
/** Longest average wait counted (s): rare trains are still worth taking. */
const MAX_WAIT = 30 * 60;
/** The region and a margin (TER stations just outside are kept, further ones dropped). */
const [minLat, minLng, maxLat, maxLng] = REGION.transitBox;
const BBOX = { minLng, maxLng, minLat, maxLat };

const [gtfsDirs, dateArg] = process.argv.slice(2);
if (!gtfsDirs) {
  console.error('Usage: node scripts/build-transit-network.mjs <unzipped GTFS dir> [YYYYMMDD]');
  process.exit(1);
}

/** Minimal CSV line parser (GTFS: quoted fields may contain commas). */
function parseLine(line) {
  if (!line.includes('"')) return line.split(',');
  const out = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') (field += '"'), i++;
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') out.push(field), (field = '');
    else field += c;
  }
  out.push(field);
  return out;
}

function readTable(gtfsDir, name, optional = false) {
  const path = join(gtfsDir, name);
  if (optional && !existsSync(path)) return [];
  const lines = readFileSync(path, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
  const header = parseLine(lines[0]);
  return lines.slice(1).map((line) => {
    const values = parseLine(line);
    return Object.fromEntries(header.map((h, i) => [h, values[i] ?? '']));
  });
}

const toSeconds = (time) => {
  const [h, m, s] = time.split(':').map(Number);
  return h * 3600 + m * 60 + s;
};

/** All feeds together; ids are prefixed with the feed's number (`0:`, `1:`…). */
const routes = new Map();
/** trip_id → line key (route + direction). */
const tripLine = new Map();
const stops = new Map();
/** trip_id → [[sequence, station, departure s], …]. */
const tripStops = new Map();
let DATE;

for (const [feed, gtfsDir] of gtfsDirs.split(',').entries()) {
  const id = (value) => `${feed}:${value}`;
  // ---- Day: a Tuesday in the timetable's validity (the first one at least a week ahead) ----
  const calendar = readTable(gtfsDir, 'calendar.txt', true);
  const calendarDates = readTable(gtfsDir, 'calendar_dates.txt', true);
  const pickDate = () => {
    if (dateArg) return dateArg;
    // Not before today: a feed may still list a past period.
    const today = new Date().toISOString().slice(0, 10).replaceAll('-', '');
    const first = [...calendar.map((c) => c.start_date), ...calendarDates.map((d) => d.date)].sort()[0];
    const start = first > today ? first : today;
    const date = new Date(Date.UTC(+start.slice(0, 4), +start.slice(4, 6) - 1, +start.slice(6, 8) + 7));
    while (date.getUTCDay() !== 2) date.setUTCDate(date.getUTCDate() + 1);
    return date.toISOString().slice(0, 10).replaceAll('-', '');
  };
  const date = pickDate();
  DATE ??= date;
  const weekday = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][
    new Date(Date.UTC(+date.slice(0, 4), +date.slice(4, 6) - 1, +date.slice(6, 8))).getUTCDay()
  ];
  const services = new Set(calendar.filter((c) => c[weekday] === '1' && c.start_date <= date && date <= c.end_date).map((c) => c.service_id));
  for (const d of calendarDates) {
    if (d.date !== date) continue;
    if (d.exception_type === '1') services.add(d.service_id);
    else services.delete(d.service_id);
  }

  // ---- Rail routes and their trips that day ----
  for (const r of readTable(gtfsDir, 'routes.txt')) if (RAIL_TYPES.has(r.route_type) && (REGION.routeFilter?.(r) ?? true)) routes.set(id(r.route_id), r);
  for (const t of readTable(gtfsDir, 'trips.txt')) {
    if (routes.has(id(t.route_id)) && services.has(t.service_id)) tripLine.set(id(t.trip_id), `${id(t.route_id)}|${t.direction_id || '0'}`);
  }

  // ---- Stations: stops → parent stop areas ----
  const feedStops = new Map(readTable(gtfsDir, 'stops.txt').map((s) => [s.stop_id, s]));
  for (const [stopId, stop] of feedStops) stops.set(id(stopId), stop);
  const stationOf = (stopId) => {
    const stop = feedStops.get(stopId);
    return id(stop?.parent_station && feedStops.has(stop.parent_station) ? stop.parent_station : stopId);
  };

  // ---- Stop times of those trips (streamed: the file is ~1 GB) ----
  const input = createInterface({ input: createReadStream(join(gtfsDir, 'stop_times.txt')), crlfDelay: Infinity });
  let header;
  let tripColumn;
  for await (const line of input) {
    if (!header) {
      header = parseLine(line.replace(/^\uFEFF/, ''));
      tripColumn = header.indexOf('trip_id');
      continue;
    }
    // Quick skip of the other trips' lines (trip_id first in most feeds).
    if (tripColumn === 0 && !tripLine.has(id(line.slice(0, line.indexOf(','))))) continue;
    const v = parseLine(line);
    const tripId = id(v[tripColumn]);
    if (!tripLine.has(tripId)) continue;
    const row = Object.fromEntries(header.map((h, i) => [h, v[i]]));
    const time = row.departure_time || row.arrival_time;
    if (!time) continue;
    let list = tripStops.get(tripId);
    if (!list) tripStops.set(tripId, (list = []));
    list.push([Number(row.stop_sequence), stationOf(row.stop_id), toSeconds(time)]);
  }
  console.log(`feed ${feed} (${gtfsDir}): ${date}, ${services.size} services`);
}

// ---- Lines: waits per station, ride times per hop ----
/** line key → { departures: Map<station, count>, hops: Map<"a>b", number[]> } */
const lines = new Map();
for (const [tripId, list] of tripStops) {
  list.sort((a, b) => a[0] - b[0]);
  const key = tripLine.get(tripId);
  let line = lines.get(key);
  if (!line) lines.set(key, (line = { departures: new Map(), hops: new Map() }));
  for (let i = 0; i + 1 < list.length; i++) {
    const [, from, dep] = list[i];
    const [, to, arr] = list[i + 1];
    if (dep < WINDOW_START || dep > WINDOW_END || from === to) continue;
    line.departures.set(from, (line.departures.get(from) ?? 0) + 1);
    const hop = `${from}>${to}`;
    if (!line.hops.has(hop)) line.hops.set(hop, []);
    line.hops.get(hop).push(Math.max(30, arr - dep));
  }
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

const stationIndex = new Map();
const coords = [];
const indexOf = (stationId) => {
  if (stationIndex.has(stationId)) return stationIndex.get(stationId);
  const stop = stops.get(stationId);
  const lng = Number(stop?.stop_lon);
  const lat = Number(stop?.stop_lat);
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return -1;
  if (lng < BBOX.minLng || lng > BBOX.maxLng || lat < BBOX.minLat || lat > BBOX.maxLat) return -1;
  stationIndex.set(stationId, coords.length / 2);
  coords.push(Math.round(lng * 1e5) / 1e5, Math.round(lat * 1e5) / 1e5);
  return coords.length / 2 - 1;
};

const windowSeconds = WINDOW_END - WINDOW_START;
const outLines = [];
/** Station index → modes of the lines kept that serve it. */
const stationModes = new Map();
for (const [key, line] of [...lines].sort(([a], [b]) => a.localeCompare(b))) {
  const boarding = [];
  for (const [station, count] of line.departures) {
    const index = indexOf(station);
    if (index >= 0) boarding.push(index, Math.min(MAX_WAIT, Math.round(windowSeconds / count / 2)));
  }
  const edges = [];
  for (const [hop, times] of line.hops) {
    const [from, to] = hop.split('>').map(indexOf);
    if (from >= 0 && to >= 0) edges.push(from, to, median(times));
  }
  if (edges.length === 0) continue;
  const route = routes.get(key.split('|')[0]);
  for (let k = 0; k < edges.length; k += 3) {
    for (const station of [edges[k], edges[k + 1]]) {
      if (!stationModes.has(station)) stationModes.set(station, new Set());
      stationModes.get(station).add(STOP_MODES[route.route_type]);
    }
  }
  outLines.push({ n: REGION.lineId?.(route) ?? route.route_short_name, s: boarding, e: edges });
}

const network = {
  v: 1,
  date: DATE,
  source: REGION.transitSource,
  stations: coords,
  lines: outLines,
};
mkdirSync(dirname(OUTPUT), { recursive: true });
writeFileSync(OUTPUT, JSON.stringify(network));

if (REGION.stopSearch) {
  // Stops by name: one result per name and place (the two platforms of a stop, a TER station and
  // the tram stop of the same name next to it).
  const names = [...stationIndex].map(([id, index]) => [stops.get(id)?.stop_name?.trim() ?? '', index]);
  const kept = [];
  for (const [name, index] of names.sort((a, b) => a[0].localeCompare(b[0], 'fr'))) {
    const modes = stationModes.get(index);
    if (!name || !modes) continue;
    const lng = coords[2 * index];
    const lat = coords[2 * index + 1];
    const same = kept.find((s) => s[0] === name && Math.hypot((s[1] - lng) * 78_000, (s[2] - lat) * 111_000) < SAME_STOP);
    if (same) for (const mode of modes) same[3].add(mode);
    else kept.push([name, lng, lat, new Set(modes)]);
  }
  const order = Object.values(STOP_MODES);
  const file = { v: 1, date: DATE, source: REGION.transitSource, stops: kept.map(([name, lng, lat, modes]) => [name, lng, lat, [...modes].sort((a, b) => order.indexOf(a) - order.indexOf(b)).join(' ')]) };
  writeFileSync(STOPS_OUTPUT, JSON.stringify(file));
  console.log(`${kept.length} stops → ${STOPS_OUTPUT} (${Math.round(JSON.stringify(file).length / 1024)} KB)`);
}
console.log(
  `${DATE}: ${tripStops.size} trips, ${coords.length / 2} stations, ${outLines.length} lines → ${OUTPUT} (${Math.round(JSON.stringify(network).length / 1024)} KB)`,
);
