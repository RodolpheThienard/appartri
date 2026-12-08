#!/usr/bin/env node
/**
 * Builds website/data/v1/<pack>/stations.json from a GTFS feed, for regions other than
 * Île-de-France (scripts/build-stations.mjs): the stops of the lines that have a station line id
 * (scripts/lib/regions.mjs `lineId`, e.g. Bordeaux's trams bdx-ta … bdx-tf), merged by name
 * within 400 m, for the "station of my lines nearby" criterion (src/lib/stations.ts).
 * Usage: PACK=bordeaux node scripts/build-stations-gtfs.mjs <unzipped GTFS dir>
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PACK, PACK_DIR, REGION } from './lib/regions.mjs';

const dir = process.argv[2];
if (!dir || !REGION.lineId) {
  console.error('usage: PACK=<pack with lineId> node scripts/build-stations-gtfs.mjs <unzipped GTFS dir>');
  process.exit(1);
}
const MERGE_METERS = 400;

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
function* rows(name) {
  const lines = readFileSync(join(dir, name), 'utf8').replace(/^﻿/, '').split(/\r?\n/);
  const header = parseLine(lines[0]);
  for (const line of lines.slice(1)) if (line) yield Object.fromEntries(parseLine(line).map((v, i) => [header[i], v]));
}

const lineOfRoute = new Map();
for (const route of rows('routes.txt')) {
  const id = REGION.lineId(route);
  if (id) lineOfRoute.set(route.route_id, id);
}
const lineOfTrip = new Map();
for (const trip of rows('trips.txt')) if (lineOfRoute.has(trip.route_id)) lineOfTrip.set(trip.trip_id, lineOfRoute.get(trip.route_id));

// Stops served by those trips (stop_times streamed line by line: it is large).
const stopLines = new Map();
const text = readFileSync(join(dir, 'stop_times.txt'), 'utf8');
let header;
let tripColumn;
let stopColumn;
for (const line of text.split(/\r?\n/)) {
  if (!line) continue;
  if (!header) {
    header = parseLine(line.replace(/^﻿/, ''));
    tripColumn = header.indexOf('trip_id');
    stopColumn = header.indexOf('stop_id');
    continue;
  }
  const v = parseLine(line);
  const lineId = lineOfTrip.get(v[tripColumn]);
  if (!lineId) continue;
  if (!stopLines.has(v[stopColumn])) stopLines.set(v[stopColumn], new Set());
  stopLines.get(v[stopColumn]).add(lineId);
}

const meters = (a, b) => Math.hypot((a[0] - b[0]) * 111_320 * Math.cos(((a[1] + b[1]) / 2) * (Math.PI / 180)), (a[1] - b[1]) * 110_574);
const byName = new Map();
for (const stop of rows('stops.txt')) {
  const lines = stopLines.get(stop.stop_id);
  const at = [Number(stop.stop_lon), Number(stop.stop_lat)];
  const name = stop.stop_name.trim();
  if (!lines || !name || !at.every(Number.isFinite)) continue;
  const clusters = byName.get(name) ?? [];
  let cluster = clusters.find((c) => meters(c.at, at) <= MERGE_METERS);
  if (!cluster) clusters.push((cluster = { sum: [0, 0], n: 0, at, lines: new Set() }));
  cluster.sum[0] += at[0];
  cluster.sum[1] += at[1];
  cluster.n++;
  cluster.at = [cluster.sum[0] / cluster.n, cluster.sum[1] / cluster.n];
  for (const line of lines) cluster.lines.add(line);
  byName.set(name, clusters);
}

const lines = [...new Set([...byName.values()].flat().flatMap((c) => [...c.lines]))].sort();
const index = new Map(lines.map((id, i) => [id, i]));
const stations = [...byName.entries()]
  .flatMap(([name, clusters]) => clusters.map((c) => [Number(c.at[0].toFixed(5)), Number(c.at[1].toFixed(5)), name, ...[...c.lines].sort().map((id) => index.get(id))]))
  .sort((a, b) => a[2].localeCompare(b[2], 'fr'));
const data = { v: 1, date: new Date().toISOString().slice(0, 10), source: REGION.transitSource, lines, stations };
const out = join(PACK_DIR, 'stations.json');
writeFileSync(out, JSON.stringify(data) + '\n');
console.log(`${PACK}: ${stations.length} stations, lines ${lines.join(' ')} → ${out} (${Math.round(JSON.stringify(data).length / 1024)} KB)`);
