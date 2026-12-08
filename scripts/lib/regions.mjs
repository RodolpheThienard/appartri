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
  },
  bordeaux: {
    name: 'Bordeaux Métropole',
    // The 28 communes (44.73–45.03 N, 0.83–0.40 W) and a margin.
    box: [44.68, -0.9, 45.08, -0.34],
    overpassArea: null,
    // Down to Arcachon, Libourne and Saint-André-de-Cubzac (TER).
    transitBox: [44.5, -1.25, 45.25, 0.0],
    // Tram, TER, and the river shuttle (BAT³); buses are left out (too many stops).
    routeTypes: ['0', '2', '4'],
    transitSource: 'TBM GTFS (Bordeaux Métropole, Licence Ouverte) and SNCF GTFS (ODbL)',
    lineId: (route) => (route.route_type === '0' ? `bdx-t${route.route_short_name.toLowerCase()}` : null),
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
