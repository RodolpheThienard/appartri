/**
 * Recorded energy ratings (DATA-02): the DPE ("diagnostic de performance énergétique") records of
 * the listing's building, from the ADEME open data "DPE Logements existants (depuis juillet 2021)"
 * (data.ademe.fr, Licence Ouverte 2.0), asked through the API layer (api.ts) by position.
 *
 * Only for listings whose exact position is known (an address, or placed by hand): around a
 * district center the records would be those of another building. The building is the address of
 * the nearest record within BUILDING_RADIUS; its records give the usual class, the construction
 * period, the energy bill the records estimate (€ per m² a year, and for the listing's surface),
 * and the record of the listing's own flat when one has the same surface (± 1 m²).
 * Information only: no effect on the score.
 */
import type { LngLat } from './geo';

export const DPE_URL = 'https://data.ademe.fr/data-fair/api/v1/datasets/dpe03existant/lines';
/** Records further than this from the listing are another building's. */
export const BUILDING_RADIUS = 40;
/** Records kept per building (most recent first). */
const MAX_RECORDS = 60;
export const ENERGY_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G'] as const;
export type EnergyLetter = (typeof ENERGY_LETTERS)[number];
/** Same flat: surfaces within this many m². */
export const SURFACE_TOLERANCE = 1;

/**
 * One DPE of the building: class, surface (m²), year it was made, and the yearly energy bill it
 * estimates (€, standard use: heating, hot water, cooling, lighting, auxiliaries; 0 when not given).
 */
export type DpeRecord = [cls: EnergyLetter, surface: number, year: number, cost?: number];

/** Since the "loi Climat et résilience" (2021), flats of these classes can no longer be let, from 1 January of the year. */
export const RENTAL_BAN: Partial<Record<EnergyLetter, number>> = { G: 2025, F: 2028, E: 2034 };

/** The building's records (null: no DPE recorded around the position). */
export interface BuildingDpe {
  address: string;
  /** Distance from the listing to the building's address point. */
  meters: number;
  /** "avant 1948", "1948-1974"… as ADEME gives it. */
  period?: string;
  records: DpeRecord[];
}

const FIELDS = ['etiquette_dpe', 'surface_habitable_logement', 'date_etablissement_dpe', 'cout_total_5_usages', 'adresse_ban', 'periode_construction', '_geopoint'];

export function dpeUrl(point: LngLat): string {
  const url = new URL(DPE_URL);
  url.search = new URLSearchParams({
    geo_distance: `${point[0].toFixed(6)},${point[1].toFixed(6)},${BUILDING_RADIUS}`,
    select: FIELDS.join(','),
    size: '200',
  }).toString();
  return url.toString();
}

/** Cache key of a position (≈1 m). */
export const energyKey = (point: LngLat) => `${point[0].toFixed(5)},${point[1].toFixed(5)}`;

const asRecord = (v: unknown): Record<string, unknown> | undefined =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;

/** Straight-line meters between two positions (short distances). */
function meters(a: LngLat, b: LngLat): number {
  const dx = (a[0] - b[0]) * 111_320 * Math.cos(((a[1] + b[1]) / 2) * (Math.PI / 180));
  const dy = (a[1] - b[1]) * 110_574;
  return Math.hypot(dx, dy);
}

/** The building in an API answer: the nearest record's address and its records. */
export function parseDpe(json: unknown, point: LngLat): BuildingDpe | null {
  const results = asRecord(json)?.results;
  if (!Array.isArray(results)) throw new Error('unexpected DPE answer');
  const rows = results.flatMap((row) => {
    const r = asRecord(row);
    const cls = String(r?.etiquette_dpe ?? '');
    const surface = Number(r?.surface_habitable_logement);
    const year = Number(String(r?.date_etablissement_dpe ?? '').slice(0, 4));
    const address = typeof r?.adresse_ban === 'string' ? r.adresse_ban.trim() : '';
    const geo = typeof r?._geopoint === 'string' ? r._geopoint.split(',').map(Number) : [];
    if (!(ENERGY_LETTERS as readonly string[]).includes(cls) || !address || geo.length !== 2 || !geo.every(Number.isFinite)) return [];
    const at: LngLat = [geo[1]!, geo[0]!];
    const period = typeof r?.periode_construction === 'string' ? r.periode_construction : undefined;
    const cost = Number(r?.cout_total_5_usages);
    return [
      {
        cls: cls as EnergyLetter,
        surface: Number.isFinite(surface) ? Math.round(surface * 10) / 10 : 0,
        year: year || 0,
        cost: Number.isFinite(cost) && cost > 0 ? Math.round(cost) : 0,
        address,
        period,
        meters: meters(point, at),
      },
    ];
  });
  if (rows.length === 0) return null;
  const nearest = rows.reduce((a, b) => (b.meters < a.meters ? b : a));
  const building = rows.filter((row) => row.address === nearest.address).sort((a, b) => b.year - a.year);
  const periods = building.map((row) => row.period).filter(Boolean);
  return {
    address: nearest.address,
    meters: Math.round(nearest.meters),
    ...(periods.length ? { period: periods[0] } : {}),
    records: building.slice(0, MAX_RECORDS).map((row): DpeRecord => [row.cls, row.surface, row.year, row.cost]),
  };
}

/** What the badge says about a building's records, compared with the listing. */
export interface EnergySummary {
  address: string;
  count: number;
  /** Most frequent class, and the range. */
  usual: EnergyLetter;
  best: EnergyLetter;
  worst: EnergyLetter;
  period?: string;
  /** Energy bill estimated by the records: median € per m² a year, and for the listing's surface (€ a year). */
  costPerM2?: number;
  cost?: { surface: number; perYear: number };
  /** Record of a flat with the listing's surface (the most recent), with its estimated bill (€ a year). */
  match?: { cls: EnergyLetter; surface: number; year: number; cost?: number };
  /** The listing's own class, when it differs from the matching record. */
  listed?: EnergyLetter;
  /** Class of the flat (the listing's, else its record's) when it can no longer be let from a year. */
  rentalBan?: { cls: EnergyLetter; year: number };
}

/** Median of numbers (none: undefined). */
function median(values: number[]): number | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** A yearly bill shown rounded: to 10 € below 1,000 €, to 50 € above. */
const roundBill = (euros: number) => (euros < 1000 ? Math.round(euros / 10) * 10 : Math.round(euros / 50) * 50);

export function summarizeDpe(building: BuildingDpe, listing: { surface?: number; energyClass?: string }): EnergySummary | null {
  const { records } = building;
  if (records.length === 0) return null;
  const counts = new Map<EnergyLetter, number>();
  for (const [cls] of records) counts.set(cls, (counts.get(cls) ?? 0) + 1);
  const ranked = [...counts].sort((a, b) => b[1] - a[1] || ENERGY_LETTERS.indexOf(a[0]) - ENERGY_LETTERS.indexOf(b[0]));
  const indexes = records.map(([cls]) => ENERGY_LETTERS.indexOf(cls));
  const surface = listing.surface;
  const match = surface ? records.find(([, s]) => Math.abs(s - surface) <= SURFACE_TOLERANCE) : undefined;
  const listed = listing.energyClass?.toUpperCase();
  const perM2 = median(records.flatMap(([, s, , cost]) => (cost && s > 0 ? [cost / s] : [])));
  const flatClass = (ENERGY_LETTERS as readonly string[]).includes(listed ?? '') ? (listed as EnergyLetter) : match?.[0];
  const banYear = flatClass ? RENTAL_BAN[flatClass] : undefined;
  return {
    address: building.address,
    count: records.length,
    usual: ranked[0]![0],
    best: ENERGY_LETTERS[Math.min(...indexes)]!,
    worst: ENERGY_LETTERS[Math.max(...indexes)]!,
    ...(building.period ? { period: building.period } : {}),
    ...(perM2 !== undefined ? { costPerM2: Math.round(perM2) } : {}),
    ...(perM2 !== undefined && surface ? { cost: { surface, perYear: roundBill(perM2 * surface) } } : {}),
    ...(match ? { match: { cls: match[0], surface: match[1], year: match[2], ...(match[3] ? { cost: roundBill(match[3]) } : {}) } } : {}),
    ...(match && listed && listed !== match[0] && (ENERGY_LETTERS as readonly string[]).includes(listed) ? { listed: listed as EnergyLetter } : {}),
    ...(flatClass && banYear ? { rentalBan: { cls: flatClass, year: banYear } } : {}),
  };
}

/** Checks a cached building (storage may hold anything). */
export function sanitizeBuilding(input: unknown): BuildingDpe | null {
  const b = asRecord(input);
  if (!b || typeof b.address !== 'string' || typeof b.meters !== 'number' || !Array.isArray(b.records)) return null;
  const records = b.records.filter(
    (r): r is DpeRecord =>
      Array.isArray(r) &&
      (ENERGY_LETTERS as readonly string[]).includes(r[0]) &&
      typeof r[1] === 'number' &&
      typeof r[2] === 'number' &&
      (r[3] === undefined || typeof r[3] === 'number'),
  );
  return { address: b.address, meters: b.meters, ...(typeof b.period === 'string' ? { period: b.period } : {}), records };
}

/** Answer of the background: the building (null: none recorded), or `unavailable` (service unreachable). */
export type EnergyLookup = { status: 'found'; building: BuildingDpe | null } | { status: 'unavailable' };

// ---- Address from a matching energy rating (GEO-03) -------------------------------------------

/**
 * What a listing says about its own DPE, to find it among the records near the portal's estimate:
 * its surface and the consumption figure (kWh/m²/year, primary energy) or, failing that, the class.
 */
export interface DpeMatchQuery {
  surface: number;
  /** Consumption figure shown by the portal: with it, a match is nearly certain. */
  energyValue?: number;
  energyClass?: string;
  postalCode?: string;
  near: LngLat;
  /** Search radius around the estimate (m). */
  radius: number;
}

/** Surfaces given as integers are rounded by the portal: a wider tolerance then. */
const surfaceRange = (surface: number): [number, number] => {
  const tolerance = Number.isInteger(surface) ? 0.6 : 0.15;
  return [Math.round((surface - tolerance) * 100) / 100, Math.round((surface + tolerance) * 100) / 100];
};

/** Records with the listing's surface and consumption (or class), in its postcode, near the estimate. */
export function dpeMatchUrl(query: DpeMatchQuery): string {
  const [from, to] = surfaceRange(query.surface);
  const filters = [`surface_habitable_logement:[${from} TO ${to}]`];
  if (query.energyValue !== undefined) filters.push(`conso_5_usages_par_m2_ep:[${query.energyValue - 0.6} TO ${query.energyValue + 0.6}]`);
  else if (query.energyClass) filters.push(`etiquette_dpe:"${query.energyClass}"`);
  if (query.postalCode) filters.push(`code_postal_ban:"${query.postalCode}"`);
  const url = new URL(DPE_URL);
  url.search = new URLSearchParams({
    geo_distance: `${query.near[0].toFixed(5)},${query.near[1].toFixed(5)},${Math.round(query.radius)}`,
    qs: filters.join(' AND '),
    select: 'adresse_ban,_geopoint',
    size: '30',
  }).toString();
  return url.toString();
}

export const dpeMatchKey = (query: DpeMatchQuery) =>
  [query.near[0].toFixed(4), query.near[1].toFixed(4), query.radius, query.surface, query.energyValue ?? '', query.energyValue === undefined ? (query.energyClass ?? '') : '', query.postalCode ?? ''].join('|');

/** A building the listing's DPE may belong to. */
export interface DpeAddress {
  address: string;
  lngLat: LngLat;
}

/** The distinct addresses of the matching records (a few at most: more means no answer). */
export function parseDpeMatch(json: unknown): DpeAddress[] {
  const r = asRecord(json);
  const results = r?.results;
  if (!Array.isArray(results)) throw new Error('unexpected DPE answer');
  const addresses = new Map<string, LngLat>();
  for (const row of results) {
    const record = asRecord(row);
    const address = typeof record?.adresse_ban === 'string' ? record.adresse_ban.trim() : '';
    const geo = typeof record?._geopoint === 'string' ? record._geopoint.split(',').map(Number) : [];
    if (address && geo.length === 2 && geo.every(Number.isFinite) && !addresses.has(address)) addresses.set(address, [geo[1]!, geo[0]!]);
  }
  return [...addresses].slice(0, 5).map(([address, lngLat]) => ({ address, lngLat }));
}

/** Checks cached addresses (storage may hold anything). */
export function sanitizeDpeAddresses(input: unknown): DpeAddress[] {
  return Array.isArray(input)
    ? input.flatMap((a) => {
        const r = asRecord(a);
        const lngLat = r?.lngLat;
        return r && typeof r.address === 'string' && Array.isArray(lngLat) && lngLat.length === 2 && lngLat.every((v) => typeof v === 'number')
          ? [{ address: r.address, lngLat: [lngLat[0], lngLat[1]] as LngLat }]
          : [];
      })
    : [];
}

/**
 * The listing's building when the records point at exactly one address; `exact`: matched on the
 * consumption figure (nearly certain), else on the class only (likely).
 */
export type DpeMatch = { status: 'found'; address: string; lngLat: LngLat; exact: boolean } | { status: 'not-found' } | { status: 'unavailable' };

/** Radius searched around the portal's estimate (m): a district or area center, or a street. */
export const dpeSearchRadius = (source: 'district' | 'area' | 'street') => (source === 'street' ? 400 : 1000);
