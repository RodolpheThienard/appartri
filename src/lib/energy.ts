/**
 * Recorded energy ratings (DATA-02): the DPE ("diagnostic de performance énergétique") records of
 * the listing's building, from the ADEME open data "DPE Logements existants (depuis juillet 2021)"
 * (data.ademe.fr, Licence Ouverte 2.0), asked through the API layer (api.ts) by position.
 *
 * Only for listings whose exact position is known (an address, or placed by hand): around a
 * district center the records would be those of another building. The building is the address of
 * the nearest record within BUILDING_RADIUS; its records give the usual class, the construction
 * period, and the record of the listing's own flat when one has the same surface (± 1 m²).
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

/** One DPE of the building: class, surface (m²), year it was made. */
export type DpeRecord = [cls: EnergyLetter, surface: number, year: number];

/** The building's records (null: no DPE recorded around the position). */
export interface BuildingDpe {
  address: string;
  /** Distance from the listing to the building's address point. */
  meters: number;
  /** "avant 1948", "1948-1974"… as ADEME gives it. */
  period?: string;
  records: DpeRecord[];
}

const FIELDS = ['etiquette_dpe', 'surface_habitable_logement', 'date_etablissement_dpe', 'adresse_ban', 'periode_construction', '_geopoint'];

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
    return [{ cls: cls as EnergyLetter, surface: Number.isFinite(surface) ? Math.round(surface * 10) / 10 : 0, year: year || 0, address, period, meters: meters(point, at) }];
  });
  if (rows.length === 0) return null;
  const nearest = rows.reduce((a, b) => (b.meters < a.meters ? b : a));
  const building = rows.filter((row) => row.address === nearest.address).sort((a, b) => b.year - a.year);
  const periods = building.map((row) => row.period).filter(Boolean);
  return {
    address: nearest.address,
    meters: Math.round(nearest.meters),
    ...(periods.length ? { period: periods[0] } : {}),
    records: building.slice(0, MAX_RECORDS).map((row): DpeRecord => [row.cls, row.surface, row.year]),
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
  /** Record of a flat with the listing's surface (the most recent). */
  match?: { cls: EnergyLetter; surface: number; year: number };
  /** The listing's own class, when it differs from the matching record. */
  listed?: EnergyLetter;
}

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
  return {
    address: building.address,
    count: records.length,
    usual: ranked[0]![0],
    best: ENERGY_LETTERS[Math.min(...indexes)]!,
    worst: ENERGY_LETTERS[Math.max(...indexes)]!,
    ...(building.period ? { period: building.period } : {}),
    ...(match ? { match: { cls: match[0], surface: match[1], year: match[2] } } : {}),
    ...(match && listed && listed !== match[0] && (ENERGY_LETTERS as readonly string[]).includes(listed) ? { listed: listed as EnergyLetter } : {}),
  };
}

/** Checks a cached building (storage may hold anything). */
export function sanitizeBuilding(input: unknown): BuildingDpe | null {
  const b = asRecord(input);
  if (!b || typeof b.address !== 'string' || typeof b.meters !== 'number' || !Array.isArray(b.records)) return null;
  const records = b.records.filter(
    (r): r is DpeRecord =>
      Array.isArray(r) && (ENERGY_LETTERS as readonly string[]).includes(r[0]) && typeof r[1] === 'number' && typeof r[2] === 'number',
  );
  return { address: b.address, meters: b.meters, ...(typeof b.period === 'string' ? { period: b.period } : {}), records };
}

/** Answer of the background: the building (null: none recorded), or `unavailable` (service unreachable). */
export type EnergyLookup = { status: 'found'; building: BuildingDpe | null } | { status: 'unavailable' };
