/**
 * Metro, RER and tram lines drawn on the settings map: each hop between two stations of a line
 * (from the rail network shipped with the extension, transit.ts) as a straight segment, in the
 * line's official color: a schematic map of the network, not the track. Pure part (GeoJSON), so
 * it is tested without a map.
 */
import { LINE_COLORS } from './line-logos';
import { lineMode, STATION_LINES, type StationLine } from './stations';
import type { TransitNetwork } from './transit';

/** Line id of a network line's short name ("14" → m14, "3B" → m3b, "A" → rer-a, "T3a" → t3a); null: not drawn (trains, CDG VAL…). */
export function networkLine(name: string): StationLine | null {
  const n = name.trim();
  // Networks built with station line ids (Bordeaux: bdx-ta …).
  if ((STATION_LINES as readonly string[]).includes(n)) return n as StationLine;
  let id: string;
  if (/^\d+B?$/i.test(n)) id = `m${n.toLowerCase()}`;
  else if (/^[A-E]$/.test(n)) id = `rer-${n.toLowerCase()}`;
  else if (/^T\d+[ab]?$/i.test(n)) id = n.toLowerCase();
  else return null;
  return (STATION_LINES as readonly string[]).includes(id) ? (id as StationLine) : null;
}

/** Drawing order: RER under, then trams, metro on top. */
const ORDER = { rer: 0, tram: 1, metro: 2 } as const;

/** Name prefix of the main bus lines in a network (build script: regions.mjs `lineId`). */
export const MAIN_BUS_PREFIX = 'bus+ ';

/** The main bus lines (Bordeaux: Lianes), one feature per pair of stops, both directions merged. */
export function mainBusLinesGeoJson(network: TransitNetwork): GeoJSON.FeatureCollection<GeoJSON.LineString> {
  const at = (i: number): [number, number] => [network.stations[2 * i]!, network.stations[2 * i + 1]!];
  const seen = new Set<string>();
  const features: GeoJSON.Feature<GeoJSON.LineString>[] = [];
  for (const line of network.lines) {
    if (!line.n.startsWith(MAIN_BUS_PREFIX)) continue;
    const name = line.n.slice(MAIN_BUS_PREFIX.length);
    for (let k = 0; k + 2 < line.e.length; k += 3) {
      const a = line.e[k]!;
      const b = line.e[k + 1]!;
      const key = `${name}|${Math.min(a, b)}|${Math.max(a, b)}`;
      if (a === b || seen.has(key)) continue;
      seen.add(key);
      features.push({ type: 'Feature', properties: { line: name }, geometry: { type: 'LineString', coordinates: [at(a), at(b)] } });
    }
  }
  return { type: 'FeatureCollection', features };
}

/** One feature per line and pair of stations (both directions merged). */
export function transitLinesGeoJson(network: TransitNetwork): GeoJSON.FeatureCollection<GeoJSON.LineString> {
  const at = (i: number): [number, number] => [network.stations[2 * i]!, network.stations[2 * i + 1]!];
  const seen = new Set<string>();
  const features: GeoJSON.Feature<GeoJSON.LineString>[] = [];
  for (const line of network.lines) {
    const id = networkLine(line.n);
    if (!id) continue;
    for (let k = 0; k + 2 < line.e.length; k += 3) {
      const a = line.e[k]!;
      const b = line.e[k + 1]!;
      const key = `${id}|${Math.min(a, b)}|${Math.max(a, b)}`;
      if (a === b || seen.has(key)) continue;
      seen.add(key);
      features.push({
        type: 'Feature',
        properties: { line: id, color: LINE_COLORS[id][0], order: ORDER[lineMode(id)] },
        geometry: { type: 'LineString', coordinates: [at(a), at(b)] },
      });
    }
  }
  return { type: 'FeatureCollection', features };
}
