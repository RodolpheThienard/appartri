/**
 * Metro, RER and tram near a listing: one criterion, "a station of the lines I picked within N
 * minutes on foot". The stations of the city and their lines come with its data pack
 * (data-pack.ts `stations.json`: Île-de-France from the Île-de-France Mobilités open data,
 * scripts/build-stations.mjs; Bordeaux from the TBM GTFS, scripts/build-stations-gtfs.mjs) and are
 * looked up in the background script.
 */
import type { CityId } from './cities';
import type { DataFile } from './data-pack';
import { distanceKm, type LngLat } from './geo';
import { WALK_METERS_PER_MINUTE } from './supermarkets';

export const STATIONS_PATH: DataFile = 'stations.json';

/** Lines that can be picked, in the order shown: metro, RER, tram (Paris), then Bordeaux's trams. */
export const STATION_LINES = [
  'm1', 'm2', 'm3', 'm3b', 'm4', 'm5', 'm6', 'm7', 'm7b', 'm8', 'm9', 'm10', 'm11', 'm12', 'm13', 'm14',
  'rer-a', 'rer-b', 'rer-c', 'rer-d', 'rer-e',
  't1', 't2', 't3a', 't3b', 't4', 't5', 't6', 't7', 't8', 't9', 't10', 't11', 't12', 't13', 't14',
  'bdx-ta', 'bdx-tb', 'bdx-tc', 'bdx-td', 'bdx-te', 'bdx-tf',
] as const;
export type StationLine = (typeof STATION_LINES)[number];
export type LineMode = 'metro' | 'rer' | 'tram';

export const lineMode = (line: StationLine): LineMode => (line.startsWith('rer-') ? 'rer' : line.startsWith('m') ? 'metro' : 'tram');
/** City of a line: Bordeaux's start with `bdx-`, the others are Paris'. */
export const lineCity = (line: StationLine): CityId => (line.startsWith('bdx-') ? 'bordeaux' : 'paris');
/** Lines that can be picked in a city. */
export const stationLinesOf = (city: CityId | null): StationLine[] => STATION_LINES.filter((line) => lineCity(line) === (city ?? 'paris'));

/** What a line is called on the network: "14", "3bis", "A", "T3a"; Bordeaux's trams "A" … "F". */
export const lineName = (line: StationLine): string => {
  if (line.startsWith('bdx-t')) return line.slice(5).toUpperCase();
  if (line.startsWith('rer-')) return line.slice(4).toUpperCase();
  if (line.startsWith('t')) return `T${line.slice(1)}`;
  return line.slice(1).replace('b', 'bis');
};

/** A station of one of the lines picked within `minutes` on foot. */
export interface StationsRule {
  minutes: number;
  lines: StationLine[];
}

export const DEFAULT_STATIONS_RULE: StationsRule = { minutes: 8, lines: ['m1', 'm14', 'rer-a'] };
/** The rule a city's criterion starts with. */
export function defaultStationsRule(city: CityId | null): StationsRule {
  if (city === 'bordeaux') return { minutes: 8, lines: ['bdx-ta', 'bdx-tb', 'bdx-tc'] };
  return { ...DEFAULT_STATIONS_RULE, lines: [...DEFAULT_STATIONS_RULE.lines] };
}
export const MAX_STATION_MINUTES = 30;

/** The shipped file: line ids, and stations as [lng, lat, name, line index…]. */
export interface StationData {
  lines: string[];
  stations: (number | string)[][];
}

export function sanitizeStations(input: unknown): StationData | null {
  const d = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : null;
  if (!d || !Array.isArray(d.lines) || !Array.isArray(d.stations)) return null;
  const lines = d.lines.filter((l): l is string => typeof l === 'string');
  const stations = d.stations.filter(
    (s): s is (number | string)[] => Array.isArray(s) && s.length >= 4 && typeof s[0] === 'number' && typeof s[1] === 'number' && typeof s[2] === 'string',
  );
  return stations.length ? { lines, stations } : null;
}

/** Nearest station serving a line picked: its name, the lines picked it serves, meters; none within twice the time. */
export type StationLookup = { status: 'found'; station?: { name: string; lines: StationLine[]; meters: number } } | { status: 'outside' };

/** Area of a station file: its stations and ~3 km around; outside it, the file says nothing. */
const coverages = new WeakMap<StationData, [number, number, number, number]>();
function coverage(data: StationData): [number, number, number, number] {
  let box = coverages.get(data);
  if (!box) {
    box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const station of data.stations) {
      const [lng, lat] = station as [number, number];
      box = [Math.min(box[0], lng), Math.min(box[1], lat), Math.max(box[2], lng), Math.max(box[3], lat)];
    }
    box = [box[0] - 0.04, box[1] - 0.03, box[2] + 0.04, box[3] + 0.03];
    coverages.set(data, box);
  }
  return box;
}

export function nearestStation(data: StationData, point: LngLat, rule: StationsRule): StationLookup {
  const [w, s, e, n] = coverage(data);
  if (point[0] < w || point[0] > e || point[1] < s || point[1] > n) return { status: 'outside' };
  const wanted = new Set(rule.lines.map((line) => data.lines.indexOf(line)).filter((i) => i >= 0));
  const reach = 2 * rule.minutes * WALK_METERS_PER_MINUTE;
  let best: { name: string; lines: StationLine[]; meters: number } | undefined;
  for (const station of data.stations) {
    const served = (station.slice(3) as number[]).filter((i) => wanted.has(i));
    if (served.length === 0) continue;
    const meters = distanceKm(point, [station[0] as number, station[1] as number]) * 1000;
    if (meters > reach || (best && meters >= best.meters)) continue;
    best = { name: station[2] as string, lines: served.map((i) => data.lines[i] as StationLine), meters: Math.round(meters) };
  }
  return { status: 'found', ...(best ? { station: best } : {}) };
}

/** Lookup cache key: position (≈1 m) and rule. */
export function stationsKey(point: LngLat, rule: StationsRule): string {
  return `${point[0].toFixed(5)},${point[1].toFixed(5)}|${rule.minutes}|${rule.lines.join(',')}`;
}

export function sanitizeStationsRule(input: unknown): StationsRule | null {
  const r = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : null;
  if (!r || typeof r.minutes !== 'number' || !Number.isFinite(r.minutes) || !Array.isArray(r.lines)) return null;
  const lines = STATION_LINES.filter((line) => (r.lines as unknown[]).includes(line));
  if (lines.length === 0) return null;
  return { minutes: Math.min(MAX_STATION_MINUTES, Math.max(1, Math.round(r.minutes))), lines };
}
