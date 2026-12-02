import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { describeReason } from '@/lib/badge';
import type { LngLat } from '@/lib/geo';
import { isForSale, parcelsUrl, parseSales, parseSection, sanitizeSales, summarizeMarket, dvfUrl, type Sale } from '@/lib/market';
import { DEFAULT_THRESHOLDS } from '@/lib/profile';
import { scoreListing } from '@/lib/scoring';

const fixture = (name: string) => JSON.parse(readFileSync(`tests/fixtures/api/${name}`, 'utf8'));
/** Jardin des Plantes district center (75005). */
const JARDIN_DES_PLANTES: LngLat = [2.3555, 48.8417];

describe('sales nearby (DATA-03)', () => {
  it('asks the cadastre for the parcels around the position', () => {
    const url = new URL(parcelsUrl(JARDIN_DES_PLANTES));
    expect(url.host).toBe('apicarto.ign.fr');
    const geom = JSON.parse(url.searchParams.get('geom')!);
    expect(geom.type).toBe('Polygon');
    expect(geom.coordinates[0]).toHaveLength(5);
  });

  it('finds the section of the parcel under (or nearest to) the position, with the arrondissement', () => {
    const section = parseSection(fixture('apicarto-parcels-jardin-des-plantes.json'), JARDIN_DES_PLANTES)!;
    expect(section.commune).toBe('75105');
    expect(section.section).toMatch(/^000[A-Z]{2}$/);
    expect(dvfUrl({ commune: '75105', section: '000AJ' })).toBe('https://app.dvf.etalab.gouv.fr/api/mutations3/75105/000AJ');
    expect(parseSection({ type: 'FeatureCollection', features: [] }, JARDIN_DES_PLANTES)).toBeNull();
    expect(() => parseSection({ error: 1 }, JARDIN_DES_PLANTES)).toThrow();
  });

  it('keeps plain sales of one flat, with a plausible price per m², newest first', () => {
    const sales = parseSales(fixture('dvf-section-75105-000AJ.json'), 2024);
    expect(sales.length).toBeGreaterThan(30);
    for (const [perM2, surface, month] of sales) {
      expect(perM2).toBeGreaterThanOrEqual(1000);
      expect(perM2).toBeLessThanOrEqual(50_000);
      expect(surface).toBeGreaterThanOrEqual(9);
      expect(month).toBeGreaterThanOrEqual(202401);
    }
    expect(sales[0]![2]).toBeGreaterThanOrEqual(sales.at(-1)![2]);
    // Paris 5e: around 10,000–15,000 €/m².
    const median = summarizeMarket(sales, {}, new Date('2026-12-01'))!.median;
    expect(median).toBeGreaterThan(8000);
    expect(median).toBeLessThan(18_000);
  });

  it('leaves out sales of several flats, of a flat with a shop, and off-plan or auction sales', () => {
    const row = (id: string, type: string, extra: Record<string, unknown> = {}) => ({
      id_mutation: id,
      date_mutation: '2025-03-01',
      nature_mutation: 'Vente',
      valeur_fonciere: '500000',
      type_local: type,
      surface_reelle_bati: '50',
      nombre_pieces_principales: '2',
      ...extra,
    });
    const json = {
      mutations: [
        row('ok', 'Appartement'),
        row('ok', 'Dépendance', { surface_reelle_bati: 'None' }),
        row('two', 'Appartement'),
        row('two', 'Appartement'),
        row('shop', 'Appartement'),
        row('shop', 'Local industriel. commercial ou assimilé'),
        row('vefa', 'Appartement', { nature_mutation: "Vente en l'état futur d'achèvement" }),
        row('tiny', 'Appartement', { surface_reelle_bati: '5' }),
      ],
    };
    expect(parseSales(json, 2024)).toEqual([[10_000, 50, 202503, 2]]);
  });

  const sales: Sale[] = [9000, 9500, 10_000, 10_500, 11_000, 12_000].map((perM2, i) => [perM2, 40 + i * 30, 202501 + i, 2]);

  it('gives the median, the middle half and the listing against them', () => {
    expect(summarizeMarket(sales, { price: 440_000, surface: 40 }, new Date('2026-06-01'))).toEqual({
      median: 10_250,
      low: 9630,
      high: 10_880,
      count: 6,
      since: 2023,
      similar: false,
      perM2: 11_000,
      gap: 7,
    });
    // Too few sales: nothing said.
    expect(summarizeMarket(sales.slice(0, 4), {}, new Date('2026-06-01'))).toBeNull();
  });

  it('only speaks of listings for sale', () => {
    expect(isForSale({ price: 1500 })).toBe(false);
    expect(isForSale({ price: 450_000 })).toBe(true);
    expect(isForSale({})).toBe(true);
    const context = { places: [], zones: [], thresholds: DEFAULT_THRESHOLDS, criteria: { minSurface: { value: 20, dealBreaker: false, weight: 2 as const } } };
    const at = (price: number) =>
      scoreListing({ id: 'x', price, surface: 40, location: { lngLat: JARDIN_DES_PLANTES, approximate: true, source: 'district' } }, context, { market: { status: 'found', sales } });
    const line = at(440_000).reasons.find((reason) => reason.type === 'market')!;
    expect(describeReason(line, 'en')).toMatch(/^Flats sold nearby since \d{4}: 6, median 10,250 €\/m² \(half between 9,630 and 10,880\)\. This one: 11,000 €\/m², 7% above\.$/);
    expect(describeReason(line, 'fr')).toContain('7 % au-dessus');
    expect(at(1500).reasons.some((reason) => reason.type === 'market')).toBe(false);
  });

  it('checks what the cache holds', () => {
    expect(sanitizeSales([[1, 2, 3, 4], [1, 'x', 3, 4], 'no'])).toEqual([[1, 2, 3, 4]]);
  });
});
