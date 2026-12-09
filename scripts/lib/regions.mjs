/**
 * Regions of the city data packs (src/lib/data-pack.ts): the build scripts write
 * website/data/v1/<pack>/ for the pack named by the PACK environment variable (default idf):
 *   PACK=bordeaux npm run shops:data
 * Then `npm run data:manifest`, and publish the website before the extension that needs it.
 */
import { join, resolve } from 'node:path';

export const REGIONS = {
  idf: {
    name: 'Île-de-France',
    /** Gradient maps: south, west, north, east (with a margin). */
    box: [48.1, 1.42, 49.26, 3.58],
    /** Overpass area filter, or null to use the box. */
    overpassArea: 'area["ISO3166-2"="FR-IDF"][admin_level=4]',
    /** Rail network: stations kept (TER stations just outside too), and GTFS route types. */
    transitBox: [48.0, 1.3, 49.35, 3.7],
    routeTypes: ['0', '1', '2', '6', '7'],
    transitSource: 'Île-de-France Mobilités GTFS (Licence Mobilités)',
    /** Network line name → station line id (src/lib/stations.ts), by GTFS route_short_name. */
    lineId: null,
    /** Routes kept among those types (all when absent). */
    routeFilter: null,
    /** stops.json for the stop search (Île-de-France: the IDFM API instead). */
    stopSearch: false,
  },
  bordeaux: {
    name: 'Bordeaux Métropole',
    // The 28 communes (44.73–45.03 N, 0.83–0.40 W) and a margin.
    box: [44.68, -0.9, 45.08, -0.34],
    overpassArea: null,
    // Down to Arcachon, Libourne and Saint-André-de-Cubzac (TER).
    transitBox: [44.5, -1.25, 45.25, 0.0],
    // Tram, TER, buses and the river shuttle (BAT³). The TBM network is small enough to take its
    // buses (about 3,000 stops): without them, much of the metropolis is far from any tram.
    routeTypes: ['0', '2', '3', '4'],
    // Not school buses (SCODI), on-demand ones (Flex') or empty runs (HLP).
    routeFilter: (route) => !/^(SCODI|Flex)|\(HLP\)/.test(route.route_long_name),
    transitSource: 'TBM GTFS (Bordeaux Métropole, Licence Ouverte) and SNCF GTFS (ODbL)',
    stopSearch: true,
    // Trams by their station line id; the other lines prefixed by their mode, so a bus "5" is
    // never taken for Paris metro 5 (src/lib/transit-lines.ts); the main buses (Lianes) as
    // "bus+ 5", drawn on the map when asked.
    lineId: (route) =>
      route.route_type === '0'
        ? `bdx-t${route.route_short_name.toLowerCase()}`
        : route.route_type === '3' && /^Lianes\b/.test(route.route_long_name)
          ? `bus+ ${route.route_short_name}`
          : `${{ 2: 'train', 3: 'bus', 4: 'boat' }[route.route_type]} ${route.route_short_name}`,
  },
};

export const PACK = process.env.PACK ?? 'idf';
if (!(PACK in REGIONS)) throw new Error(`Unknown PACK "${PACK}": ${Object.keys(REGIONS).join(', ')}`);
export const REGION = REGIONS[PACK];
/** Where the pack's files go. */
export const PACK_DIR = join(resolve(import.meta.dirname, '../..'), 'website/data/v1', PACK);

/** Overpass scope of a statement: `(area.r)` after `REGION_AREA`, or the box. */
export const OVERPASS_SCOPE = REGION.overpassArea ? '(area.r)' : `(${REGION.box.join(',')})`;
export const OVERPASS_AREA = REGION.overpassArea ? `${REGION.overpassArea}->.r;` : '';
