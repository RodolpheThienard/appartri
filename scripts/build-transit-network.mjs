#!/usr/bin/env node
/**
 * Builds the Île-de-France rail network used to estimate public transport times without an
 * API key (see src/lib/transit.ts): metro, RER, Transilien / TER trains, tram, cable car and
 * funicular. Buses are left out (tens of thousands of stops: too heavy for the extension).
 *
 * Input: the unzipped IDFM GTFS (open data, Licence Mobilités):
 *   https://eu.ftp.opendatasoft.com/stif/GTFS/IDFM-gtfs.zip (~150 MB, ~1.3 GB unzipped)
 * Usage:
 *   node scripts/build-transit-network.mjs <unzipped GTFS dir> [YYYYMMDD weekday]
 * Output: src/public/transit/idf.json
 *
 * Model, for one weekday morning (7:00–9:30):
 * - stations: GTFS parent stations (stop areas) of the stops served by rail / metro / tram;
 * - lines: one per route and direction, with the average wait at each station where it can
 *   be boarded (half the time between departures, capped) and the median ride time between
 *   consecutive stops of its trips.
 */
import { createReadStream, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUTPUT = join(ROOT, 'src/public/transit/idf.json');

/** GTFS route types kept: tram, metro, rail, cable car (gondola), funicular. */
const RAIL_TYPES = new Set(['0', '1', '2', '6', '7']);
const WINDOW_START = 7 * 3600;
const WINDOW_END = 9.5 * 3600;
/** Longest average wait counted (s): rare trains are still worth taking. */
const MAX_WAIT = 30 * 60;
/** Île-de-France and a margin (TER stations just outside are kept, further ones dropped). */
const BBOX = { minLng: 1.3, maxLng: 3.7, minLat: 48.0, maxLat: 49.35 };

const [gtfsDir, dateArg] = process.argv.slice(2);
if (!gtfsDir) {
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

function readTable(name) {
  const lines = readFileSync(join(gtfsDir, name), 'utf8').replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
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

// ---- Day: a Tuesday in the timetable's validity (the first one at least a week ahead) ----
const calendar = readTable('calendar.txt');
const calendarDates = readTable('calendar_dates.txt');
function pickDate() {
  if (dateArg) return dateArg;
  const start = calendar.map((c) => c.start_date).sort()[0];
  const date = new Date(Date.UTC(+start.slice(0, 4), +start.slice(4, 6) - 1, +start.slice(6, 8) + 7));
  while (date.getUTCDay() !== 2) date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10).replaceAll('-', '');
}
const DATE = pickDate();
const weekday = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][
  new Date(Date.UTC(+DATE.slice(0, 4), +DATE.slice(4, 6) - 1, +DATE.slice(6, 8))).getUTCDay()
];
const services = new Set(calendar.filter((c) => c[weekday] === '1' && c.start_date <= DATE && DATE <= c.end_date).map((c) => c.service_id));
for (const d of calendarDates) {
  if (d.date !== DATE) continue;
  if (d.exception_type === '1') services.add(d.service_id);
  else services.delete(d.service_id);
}

// ---- Rail routes and their trips that day ----
const routes = new Map(readTable('routes.txt').filter((r) => RAIL_TYPES.has(r.route_type)).map((r) => [r.route_id, r]));
/** trip_id → line key (route + direction). */
const tripLine = new Map();
for (const t of readTable('trips.txt')) {
  if (routes.has(t.route_id) && services.has(t.service_id)) tripLine.set(t.trip_id, `${t.route_id}|${t.direction_id || '0'}`);
}

// ---- Stations: stops → parent stop areas ----
const stops = new Map(readTable('stops.txt').map((s) => [s.stop_id, s]));
const stationOf = (stopId) => {
  const stop = stops.get(stopId);
  return stop?.parent_station && stops.has(stop.parent_station) ? stop.parent_station : stopId;
};

// ---- Stop times of those trips (streamed: the file is ~1 GB) ----
/** trip_id → [[station, departure s], …] in stop order. */
const tripStops = new Map();
const input = createInterface({ input: createReadStream(join(gtfsDir, 'stop_times.txt')), crlfDelay: Infinity });
let header;
for await (const line of input) {
  if (!header) {
    header = parseLine(line.replace(/^﻿/, ''));
    continue;
  }
  const tripId = line.slice(0, line.indexOf(','));
  if (!tripLine.has(tripId)) continue;
  const v = parseLine(line);
  const row = Object.fromEntries(header.map((h, i) => [h, v[i]]));
  const time = row.departure_time || row.arrival_time;
  if (!time) continue;
  let list = tripStops.get(tripId);
  if (!list) tripStops.set(tripId, (list = []));
  list.push([Number(row.stop_sequence), stationOf(row.stop_id), toSeconds(time)]);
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
  outLines.push({ n: routes.get(key.split('|')[0]).route_short_name, s: boarding, e: edges });
}

const network = {
  v: 1,
  date: DATE,
  source: 'Île-de-France Mobilités GTFS (Licence Mobilités)',
  stations: coords,
  lines: outLines,
};
mkdirSync(dirname(OUTPUT), { recursive: true });
writeFileSync(OUTPUT, JSON.stringify(network));
console.log(
  `${DATE}: ${tripStops.size} trips, ${coords.length / 2} stations, ${outLines.length} lines → ${OUTPUT} (${Math.round(JSON.stringify(network).length / 1024)} KB)`,
);
