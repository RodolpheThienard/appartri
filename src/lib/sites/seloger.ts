/**
 * SeLoger adapter.
 *
 * Listing pages embed their data as JSON in
 * `<script id="__UFRN_LIFECYCLE_SERVERREQUEST__">window["…"]=JSON.parse("…")</script>`.
 * We read that JSON (more stable than the generated CSS class names) and never execute page code.
 *
 * Location: `sections.location.geometry` is a Point when the address is published, otherwise
 * a (Multi)Polygon of the area: we then use its centroid and mark the location as approximate.
 */
import type { LngLat } from '../geo';
import type { Listing } from '../listing';

export const SELOGER_MATCHES = ['*://*.seloger.com/*'];
export const SELOGER_ORIGINS = ['*://*.seloger.com/*'];

const STATE_SCRIPT_ID = '__UFRN_LIFECYCLE_SERVERREQUEST__';

type Json = Record<string, unknown>;

function get(obj: unknown, ...path: (string | number)[]): unknown {
  let current: unknown = obj;
  for (const key of path) {
    if (typeof current !== 'object' || current === null) return undefined;
    current = (current as Json)[key as string];
  }
  return current;
}

const asNumber = (v: unknown): number | undefined => {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
};
const asString = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

/** Reads the embedded page state, or null if absent/unreadable. */
export function readPageState(doc: Document): Json | null {
  const text = doc.getElementById(STATE_SCRIPT_ID)?.textContent;
  if (!text) return null;
  // window["…"]=JSON.parse("<escaped JSON string>");
  const match = /JSON\.parse\(("(?:[^"\\]|\\.)*")\)/s.exec(text);
  if (!match) return null;
  try {
    const value: unknown = JSON.parse(JSON.parse(match[1]!) as string);
    return typeof value === 'object' && value !== null ? (value as Json) : null;
  } catch {
    return null;
  }
}

function isLngLat(v: unknown): v is LngLat {
  return Array.isArray(v) && v.length >= 2 && asNumber(v[0]) !== undefined && asNumber(v[1]) !== undefined;
}

/** Average of the vertices of every outer ring (good enough for small areas). */
function centroid(rings: LngLat[][]): LngLat | undefined {
  const points = rings.flatMap((ring) => {
    const closed = ring.length > 1 && ring[0]![0] === ring.at(-1)![0] && ring[0]![1] === ring.at(-1)![1];
    return closed ? ring.slice(0, -1) : ring;
  });
  if (points.length === 0) return undefined;
  const [lng, lat] = points.reduce(([a, b], [x, y]) => [a + x, b + y], [0, 0]);
  return [lng / points.length, lat / points.length];
}

export function geometryToLocation(
  geometry: unknown,
  addressPublished: boolean,
): Listing['location'] | undefined {
  const type = get(geometry, 'type');
  const coordinates = get(geometry, 'coordinates');
  if (type === 'Point' && isLngLat(coordinates)) {
    return { lngLat: [Number(coordinates[0]), Number(coordinates[1])], approximate: !addressPublished };
  }
  let outerRings: LngLat[][] = [];
  if (type === 'Polygon' && Array.isArray(coordinates)) outerRings = [coordinates[0]];
  if (type === 'MultiPolygon' && Array.isArray(coordinates)) outerRings = coordinates.map((poly) => poly?.[0]);
  outerRings = outerRings.filter((ring) => Array.isArray(ring) && ring.every(isLngLat));
  const center = centroid(outerRings);
  return center ? { lngLat: center, approximate: true } : undefined;
}

/** Parses a SeLoger listing page ("annonce"). Returns null on other pages. */
export function parseSelogerDetail(doc: Document): Listing | null {
  const classified = get(readPageState(doc), 'app_cldp', 'data', 'classified');
  const id = asString(get(classified, 'id'));
  if (!id) return null;

  const location = get(classified, 'sections', 'location');
  const product = get(classified, 'legacyTracking', 'products', 0);
  const item = get(classified, 'tracking', 'av_items', 0);
  const canonical = doc.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href;

  const listing: Listing = { id };
  const url = asString(canonical);
  const price = asNumber(get(item, 'price')) ?? asNumber(get(product, 'price'));
  const surface = asNumber(get(product, 'space'));
  const rooms = asNumber(get(product, 'nb_rooms'));
  const city = asString(get(location, 'address', 'city'));
  const postalCode = asString(get(location, 'address', 'zipCode'));
  const geo = geometryToLocation(get(location, 'geometry'), get(location, 'isAddressPublished') === true);
  if (url) listing.url = url;
  if (price !== undefined) listing.price = price;
  if (surface !== undefined) listing.surface = surface;
  if (rooms !== undefined) listing.rooms = rooms;
  if (city) listing.city = city;
  if (postalCode) listing.postalCode = postalCode;
  if (geo) listing.location = geo;
  return listing;
}
