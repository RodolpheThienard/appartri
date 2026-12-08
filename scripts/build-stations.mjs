#!/usr/bin/env node
/**
 * Builds src/public/transit/idf-stations.json: the metro, RER and tram stations of Île-de-France
 * with their lines, for the "station of my lines nearby" criterion (stations.ts).
 *
 * Source: Île-de-France Mobilités open data, dataset "arrets-lignes" (stops and the lines serving
 * them, Licence Mobilités / ODbL), exported as JSON filtered on the modes used:
 *   https://data.iledefrance-mobilites.fr/api/explore/v2.1/catalog/datasets/arrets-lignes/exports/json?where=mode%20in%20(%22Metro%22%2C%22RapidTransit%22%2C%22Tramway%22)&select=shortname%2Cstop_name%2Cstop_lon%2Cstop_lat%2Cmode%2Cnom_commune
 * (~1,600 rows, ~0.4 MB). Usage: npm run stations:data -- <that file>
 *
 * Stops of one station (one per line, a few metres apart) are merged: same name, within 400 m.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const input = process.argv[2];
if (!input) {
  console.error('usage: npm run stations:data -- <arrets-lignes export.json>');
  process.exit(1);
}
const OUT = resolve(import.meta.dirname, '../src/public/transit/idf-stations.json');
const MERGE_METERS = 400;

/** Line id from the IDFM mode and short name: m1, m3b, rer-a, t3a. */
function lineId(mode, short) {
  const s = String(short).trim().toLowerCase();
  if (mode === 'Metro') return `m${s}`;
  if (mode === 'RapidTransit') return `rer-${s}`;
  if (mode === 'Tramway') return s.startsWith('t') ? s : `t${s}`;
  return null;
}
const MODE_ORDER = { m: 0, rer: 1, t: 2 };
const modeOf = (id) => (id.startsWith('rer-') ? 'rer' : id[0]);
const rank = (id) => {
  const rest = id.replace(/^(rer-|m|t)/, '');
  const n = parseInt(rest, 10);
  return [MODE_ORDER[modeOf(id)], Number.isNaN(n) ? rest.charCodeAt(0) : n, rest];
};
const compareLines = (a, b) => {
  const [ma, na, ra] = rank(a);
  const [mb, nb, rb] = rank(b);
  return ma - mb || na - nb || ra.localeCompare(rb);
};

const meters = (a, b) => {
  const dx = (a[0] - b[0]) * 111_320 * Math.cos(((a[1] + b[1]) / 2) * (Math.PI / 180));
  const dy = (a[1] - b[1]) * 110_574;
  return Math.hypot(dx, dy);
};

const rows = JSON.parse(readFileSync(input, 'utf8'));
/** name → clusters of { sum, n, at, lines } */
const byName = new Map();
let used = 0;
for (const row of rows) {
  const line = lineId(row.mode, row.shortname);
  const at = [Number(row.stop_lon), Number(row.stop_lat)];
  const name = String(row.stop_name ?? '').trim();
  if (!line || !name || !at.every(Number.isFinite)) continue;
  used++;
  const clusters = byName.get(name) ?? [];
  let cluster = clusters.find((c) => meters(c.at, at) <= MERGE_METERS);
  if (!cluster) {
    cluster = { sum: [0, 0], n: 0, at, lines: new Set() };
    clusters.push(cluster);
  }
  cluster.sum[0] += at[0];
  cluster.sum[1] += at[1];
  cluster.n++;
  cluster.at = [cluster.sum[0] / cluster.n, cluster.sum[1] / cluster.n];
  cluster.lines.add(line);
  byName.set(name, clusters);
}

const lines = [...new Set([...byName.values()].flat().flatMap((c) => [...c.lines]))].sort(compareLines);
const index = new Map(lines.map((id, i) => [id, i]));
const stations = [...byName.entries()]
  .flatMap(([name, clusters]) => clusters.map((c) => [Number(c.at[0].toFixed(5)), Number(c.at[1].toFixed(5)), name, ...[...c.lines].sort(compareLines).map((id) => index.get(id))]))
  .sort((a, b) => a[2].localeCompare(b[2], 'fr'));

const data = {
  v: 1,
  date: new Date().toISOString().slice(0, 10),
  source: 'Île-de-France Mobilités, arrêts et lignes associées (Licence Mobilités)',
  lines,
  stations,
};
writeFileSync(OUT, JSON.stringify(data) + '\n');
console.log(`${used} stops → ${stations.length} stations, ${lines.length} lines → ${OUT} (${Math.round(JSON.stringify(data).length / 1024)} KB)`);
