/**
 * Position from the listing text (GEO-02): many listings name their street or their metro station
 * ("rue Monge", "à deux pas du métro Censier-Daubenton") while the portal only gives the district.
 * The names are read from the title and description, geocoded with the Géoplateforme (IGN) through
 * the API layer (streets within the listing's postcode, stations among points of interest), and a
 * point is kept only near the portal's own estimate (the district or area it gives), so a street
 * of the same name elsewhere, or a station named as a landmark across town, is ignored.
 *
 * The result is still approximate (a street's middle, a station): position source `street`.
 */
import { distanceKm, isValidLngLat, type LngLat } from './geo';
import { GEOCODING_URL } from './search';

/** What the text names, in the order it names them. */
export interface StreetHints {
  streets: string[];
  stations: string[];
}

/** A named point kept for the listing. */
export interface StreetPoint {
  lngLat: LngLat;
  /** "Rue Monge", "Censier - Daubenton". */
  name: string;
}

/** A point further than this from the portal's estimate is not the listing's. */
export const MAX_KM_FROM_ESTIMATE = 1.5;
const MAX_HINTS = 3;
const MIN_SCORE = 0.5;

const STREET_TYPES = ['rue', 'avenue', 'av', 'boulevard', 'bd', 'bld', 'place', 'quai', 'square', 'impasse', 'allée', 'passage', 'villa', 'cité', 'cours', 'chemin', 'sentier', 'rond-point'];
const FULL_TYPE: Record<string, string> = { av: 'avenue', bd: 'boulevard', bld: 'boulevard' };
/** A name word: capitalized (or a number: "rue du 4 Septembre"). */
const WORD = "[A-ZÀÂÄÇÉÈÊËÎÏÔÖÙÛÜŒ0-9][\\p{L}0-9'’.-]*";
/** Small words inside a name ("rue de la Pompe", "avenue des Champs-Élysées"). */
const LINK = "(?:de\\s+la|de\\s+l['’]|du|des|de|d['’]|la|le|les|l['’]|et|sur|aux|au|à)";
const NAME = `(?:${LINK}\\s*)?${WORD}(?:[\\s-]+(?:${LINK}\\s*)?${WORD}){0,4}`;
const STREET_RE = new RegExp(`(?<![\\p{L}])(${STREET_TYPES.map((type) => `${type[0]!.toUpperCase()}${type.slice(1)}|${type}`).join('|')})\\.?\\s+(${NAME})`, 'gu');
const STATION_RE = new RegExp(`(?<![\\p{L}])(?:[Mm][ée]tro|M[°º]|[Ss]tation|RER(?:\\s+[A-E])?)\\s*:?\\s+(${NAME})`, 'gu');
/** "Gare de Lyon", "gare du Nord": the whole name is what the geocoder knows. */
const GARE_RE = new RegExp(`(?<![\\p{L}])[Gg]are\\s+((?:de\\s+l['’]|de|du|d['’])\\s*${NAME})`, 'gu');
/** Capitalized words that end a name rather than belong to it. */
const NAME_STOP = /\s+(?:Paris|Métro|Metro|RER|Gare|Station|Proche|Appartement|Studio|Idéal|Calme|Lumineux|Ligne|Quartier|Situé|Située|Au|Dans|Bus|Tram)\b.*$/u;

const clean = (name: string) =>
  name
    .replace(NAME_STOP, '')
    .replace(/[.,;:!?)’'-]+$/u, '')
    .trim();

/** Street and station names in a listing's text, first ones first (a few at most). */
export function extractStreetHints(text: string | undefined): StreetHints {
  const streets: string[] = [];
  const stations: string[] = [];
  const add = (list: string[], value: string) => {
    if (value.length > 3 && list.length < MAX_HINTS && !list.some((known) => known.toLowerCase() === value.toLowerCase())) list.push(value);
  };
  for (const match of (text ?? '').matchAll(STREET_RE)) {
    const type = match[1]!.toLowerCase();
    const name = clean(match[2]!);
    // "Place de parking", "cours" of a school…: a name must hold a capitalized word.
    if (!/[A-ZÀ-Ü]/u.test(name)) continue;
    add(streets, `${FULL_TYPE[type] ?? type} ${name}`);
  }
  const found: { at: number; name: string }[] = [];
  for (const match of (text ?? '').matchAll(STATION_RE)) found.push({ at: match.index, name: clean(match[1]!) });
  for (const match of (text ?? '').matchAll(GARE_RE)) found.push({ at: match.index, name: `Gare ${clean(match[1]!)}` });
  for (const { name } of found.sort((a, b) => a.at - b.at)) if (/[A-ZÀ-Ü]/u.test(name.replace(/^Gare /, ''))) add(stations, name);
  return { streets, stations };
}

export const hasHints = (hints: StreetHints) => hints.streets.length > 0 || hints.stations.length > 0;

const normalize = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Cache key of a geocoding question. */
export const streetKey = (kind: 'street' | 'station', name: string, postalCode: string | undefined) => `${kind}|${postalCode ?? ''}|${normalize(name)}`;

/** Géoplateforme question: a street within a postcode, or a station among points of interest. */
export function streetUrl(kind: 'street' | 'station', name: string, postalCode: string | undefined): string {
  const url = new URL(GEOCODING_URL);
  const params: Record<string, string> =
    kind === 'street' ? { q: name, index: 'address', type: 'street', limit: '3' } : { q: name, index: 'poi', limit: '5' };
  if (kind === 'street' && postalCode) params.postcode = postalCode;
  url.search = new URLSearchParams(params).toString();
  return url.toString();
}

const asRecord = (v: unknown): Record<string, unknown> | undefined =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;

const isStation = (category: unknown) =>
  Array.isArray(category) && category.some((c) => /m[ée]tro|gare|station|tram|rer/i.test(String(c)));

/** Points of a Géoplateforme answer worth keeping (good score; stations only among POIs). */
export function parseStreetAnswer(json: unknown, kind: 'street' | 'station', name: string): StreetPoint[] {
  const features = asRecord(json)?.features;
  if (!Array.isArray(features)) throw new Error('unexpected geocoding answer');
  const wanted = normalize(name);
  return features.flatMap((feature) => {
    const f = asRecord(feature);
    const props = asRecord(f?.properties);
    const coordinates = asRecord(f?.geometry)?.coordinates;
    if (!props || !isValidLngLat(coordinates) || typeof props.score !== 'number' || props.score < MIN_SCORE) return [];
    const label = Array.isArray(props.name) ? String(props.name[0] ?? '') : String(props.name ?? props.street ?? '');
    if (kind === 'station' && !isStation(props.category)) return [];
    // The answer must be about that name ("rue Monge" ≠ "place Monge").
    const got = normalize(label);
    if (kind === 'street' ? got !== wanted : !got.includes(wanted) && !wanted.includes(got)) return [];
    return [{ lngLat: [coordinates[0], coordinates[1]] as LngLat, name: label }];
  });
}

/** First named point near the portal's estimate (streets before stations), or null. */
export function pickStreetPoint(candidates: readonly (readonly StreetPoint[])[], near: LngLat): StreetPoint | null {
  for (const points of candidates) {
    const close = points
      .map((point) => ({ point, km: distanceKm(point.lngLat, near) }))
      .filter(({ km }) => km <= MAX_KM_FROM_ESTIMATE)
      .sort((a, b) => a.km - b.km)[0];
    if (close) return close.point;
  }
  return null;
}

/** Checks a cached answer (storage may hold anything). */
export function sanitizeStreetPoints(input: unknown): StreetPoint[] {
  return Array.isArray(input)
    ? input.flatMap((p) => {
        const r = asRecord(p);
        return r && isValidLngLat(r.lngLat) && typeof r.name === 'string' ? [{ lngLat: [r.lngLat[0], r.lngLat[1]] as LngLat, name: r.name }] : [];
      })
    : [];
}

/** Answer of the background: the point kept, none, or `unavailable` (service unreachable). */
export type StreetLookup = { status: 'found'; point: StreetPoint } | { status: 'not-found' } | { status: 'unavailable' };
