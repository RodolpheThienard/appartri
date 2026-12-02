/**
 * Price per m² against actual sales nearby (DATA-03): the flats sold in the listing's cadastral
 * section (a few blocks in Paris, a neighborhood elsewhere), from DVF ("Demandes de valeurs
 * foncières", DGFiP, Licence Ouverte 2.0) as served by the Etalab DVF application, asked through
 * the API layer (api.ts):
 * 1. the section: IGN API Carto (cadastre), parcels around the position;
 * 2. its sales: app.dvf.etalab.gouv.fr, every sale of the section since 2021.
 *
 * A sale counts when it is a plain sale ("Vente": no new build bought off-plan, no auction…) of
 * exactly one flat (cellars and parkings sold with it allowed), with a plausible price per m².
 * Information only, for listings for sale.
 */
import { isPointInPolygon, type LngLat } from './geo';

export const PARCELS_URL = 'https://apicarto.ign.fr/api/cadastre/parcelle';
export const DVF_URL = 'https://app.dvf.etalab.gouv.fr/api/mutations3';
/** Sales of the last years count (prices move). */
export const MARKET_YEARS = 3;
/** Fewer sales than this: not enough to say. */
export const MIN_SALES = 5;
/** A listing priced below this is a rental (DVF is about sales). */
export const MIN_SALE_PRICE = 20_000;
/** Similar flats: surfaces within this ratio of the listing's, when there are enough of them. */
const SIMILAR_RATIO = 0.4;
const MIN_SIMILAR = 10;

/** A cadastral section: commune (INSEE, arrondissement in Paris, Lyon, Marseille) and prefix + section ("000AJ"). */
export interface Section {
  commune: string;
  section: string;
}

/** One flat sold: price per m², surface (m²), month (YYYYMM), main rooms. */
export type Sale = [perM2: number, surface: number, month: number, rooms: number];

/** Half side of the square asked around a position (degrees, ≈ 40 m): a point on a street touches no parcel. */
const AROUND = 0.0004;

export function parcelsUrl(point: LngLat): string {
  const [x, y] = point;
  const ring = [
    [x - AROUND, y - AROUND],
    [x + AROUND, y - AROUND],
    [x + AROUND, y + AROUND],
    [x - AROUND, y + AROUND],
    [x - AROUND, y - AROUND],
  ].map(([lng, lat]) => [Number(lng!.toFixed(6)), Number(lat!.toFixed(6))]);
  const url = new URL(PARCELS_URL);
  url.searchParams.set('geom', JSON.stringify({ type: 'Polygon', coordinates: [ring] }));
  return url.toString();
}

/** Cache key of a position for its section (≈ 10 m). */
export const sectionKey = (point: LngLat) => `${point[0].toFixed(4)},${point[1].toFixed(4)}`;

const asRecord = (v: unknown): Record<string, unknown> | undefined =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;

/** Outer rings of a GeoJSON Polygon / MultiPolygon. */
function outerRings(geometry: unknown): LngLat[][] {
  const g = asRecord(geometry);
  const polygons = g?.type === 'Polygon' ? [g.coordinates] : g?.type === 'MultiPolygon' && Array.isArray(g.coordinates) ? g.coordinates : [];
  return polygons.flatMap((polygon) => (Array.isArray(polygon) && Array.isArray(polygon[0]) ? [polygon[0] as LngLat[]] : []));
}

const squared = (a: LngLat, b: LngLat) => ((a[0] - b[0]) * Math.cos((b[1] * Math.PI) / 180)) ** 2 + (a[1] - b[1]) ** 2;

/** The section of the parcel under the position, else of the nearest parcel (by its corners); null: none around. */
export function parseSection(json: unknown, point: LngLat): Section | null {
  const features = asRecord(json)?.features;
  if (!Array.isArray(features)) throw new Error('unexpected cadastre answer');
  let best: { idu: string; distance: number } | null = null;
  for (const feature of features) {
    const f = asRecord(feature);
    const idu = asRecord(f?.properties)?.idu;
    if (typeof idu !== 'string' || !/^(?:\d{2}|2[AB])\d{3}[0-9A-Z]{3}[0-9A-Z]{2}\d{4}$/.test(idu)) continue;
    const rings = outerRings(f?.geometry);
    const inside = rings.some((ring) => isPointInPolygon(point, ring));
    const distance = inside ? 0 : Math.min(...rings.flatMap((ring) => ring.map((corner) => squared(corner, point))));
    if (!best || distance < best.distance) best = { idu, distance };
  }
  return best ? { commune: best.idu.slice(0, 5), section: best.idu.slice(5, 10) } : null;
}

export const dvfUrl = (section: Section) => `${DVF_URL}/${encodeURIComponent(section.commune)}/${encodeURIComponent(section.section)}`;
export const dvfKey = (section: Section) => `${section.commune}|${section.section}`;

/** The flats sold in a section's DVF answer (one per sale), newest first; older than `sinceYear` left out. */
export function parseSales(json: unknown, sinceYear: number): Sale[] {
  const rows = asRecord(json)?.mutations;
  if (!Array.isArray(rows)) throw new Error('unexpected DVF answer');
  const byMutation = new Map<string, Record<string, unknown>[]>();
  for (const row of rows) {
    const r = asRecord(row);
    const id = r?.id_mutation;
    if (typeof id !== 'string') continue;
    byMutation.set(id, [...(byMutation.get(id) ?? []), r!]);
  }
  const sales: Sale[] = [];
  for (const parts of byMutation.values()) {
    const first = parts[0]!;
    if (first.nature_mutation !== 'Vente') continue;
    const flats = parts.filter((part) => part.type_local === 'Appartement');
    // One flat, nothing else that is lived in or worked in (a house, a shop) in the same sale.
    if (flats.length !== 1 || parts.some((part) => part.type_local === 'Maison' || String(part.type_local).startsWith('Local'))) continue;
    const date = String(first.date_mutation ?? '');
    const year = Number(date.slice(0, 4));
    const price = Number(first.valeur_fonciere);
    const surface = Number(flats[0]!.surface_reelle_bati);
    if (!(year >= sinceYear) || !(price > 0) || !(surface >= 9)) continue;
    const perM2 = Math.round(price / surface);
    if (perM2 < 1000 || perM2 > 50_000) continue;
    const rooms = Number(flats[0]!.nombre_pieces_principales);
    sales.push([perM2, Math.round(surface), Number(date.slice(0, 4) + date.slice(5, 7)), Number.isFinite(rooms) ? rooms : 0]);
  }
  return sales.sort((a, b) => b[2] - a[2]);
}

/** Checks cached sales (storage may hold anything). */
export function sanitizeSales(input: unknown): Sale[] {
  return Array.isArray(input) ? input.filter((s): s is Sale => Array.isArray(s) && s.length === 4 && s.every((v) => typeof v === 'number' && Number.isFinite(v))) : [];
}

/** Answer of the background: the section's sales (none: [] ), or `unavailable` (service unreachable). */
export type MarketLookup = { status: 'found'; sales: Sale[] } | { status: 'outside' } | { status: 'unavailable' };

/** Value at a fraction of sorted numbers (linear between neighbors). */
function quantile(sorted: readonly number[], q: number): number {
  const at = (sorted.length - 1) * q;
  const low = Math.floor(at);
  return sorted[low]! + (sorted[Math.min(low + 1, sorted.length - 1)]! - sorted[low]!) * (at - low);
}

/** What the badge says: median and middle half of the prices per m², and the listing against them. */
export interface MarketSummary {
  median: number;
  low: number;
  high: number;
  count: number;
  /** First year counted. */
  since: number;
  /** Only flats of a size like the listing's were counted. */
  similar: boolean;
  /** The listing's price per m², and how far from the median (%, + above). */
  perM2?: number;
  gap?: number;
}

export function summarizeMarket(sales: readonly Sale[], listing: { price?: number; surface?: number }, now = new Date()): MarketSummary | null {
  const since = now.getFullYear() - MARKET_YEARS;
  const recent = sales.filter((sale) => Math.floor(sale[2] / 100) >= since);
  const surface = listing.surface;
  const alike = surface ? recent.filter((sale) => Math.abs(sale[1] - surface) <= surface * SIMILAR_RATIO) : [];
  const similar = alike.length >= MIN_SIMILAR;
  const counted = (similar ? alike : recent).map((sale) => sale[0]).sort((a, b) => a - b);
  if (counted.length < MIN_SALES) return null;
  const round = (n: number) => Math.round(n / 10) * 10;
  const median = round(quantile(counted, 0.5));
  const perM2 = listing.price && surface && listing.price >= MIN_SALE_PRICE ? Math.round(listing.price / surface) : undefined;
  return {
    median,
    low: round(quantile(counted, 0.25)),
    high: round(quantile(counted, 0.75)),
    count: counted.length,
    since,
    similar,
    ...(perM2 ? { perM2, gap: Math.round((perM2 / median - 1) * 100) } : {}),
  };
}

/** A listing for sale (or whose price is unknown): DVF says something about it. */
export const isForSale = (listing: { price?: number }) => listing.price === undefined || listing.price >= MIN_SALE_PRICE;
