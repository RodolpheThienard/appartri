// @vitest-environment jsdom
// jsdom: spec-compliant HTML parser, as for the SeLoger pages.
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  affectsLeboncoinListings,
  parseAdUrl,
  parseLeboncoinDetail,
  parseLeboncoinSearch,
  parseLocationText,
  parsePrice,
  parseRoomsAndSurface,
} from '@/lib/sites/leboncoin';

const dir = resolve(import.meta.dirname, '../fixtures/leboncoin');
const load = (path: string) => new DOMParser().parseFromString(readFileSync(path, 'utf8'), 'text/html');

describe('Leboncoin text helpers', () => {
  it('reads town, postcode and district', () => {
    expect(parseLocationText('Située à Paris 75002 Opéra.')).toEqual({ city: 'Paris', postalCode: '75002', district: 'Opéra' });
    expect(parseLocationText('Garches 92380 Porte Jaune - Petit Garches')).toEqual({
      city: 'Garches',
      postalCode: '92380',
      district: 'Porte Jaune - Petit Garches',
    });
    expect(parseLocationText('Paris 75007 · Quartier Invalides · Voir le plan')).toEqual({
      city: 'Paris',
      postalCode: '75007',
      district: 'Invalides',
    });
    expect(parseLocationText("Bois-d'Arcy 78390")).toEqual({ city: "Bois-d'Arcy", postalCode: '78390' });
  });

  it('reads prices, rooms and surfaces', () => {
    expect(parsePrice('Prix: 1 850 €.')).toBe(1850);
    expect(parsePrice('650 000 €')).toBe(650000);
    expect(parsePrice('Prix sur demande')).toBeUndefined();
    expect(parseRoomsAndSurface('Appartement · 2 pièces · 27.5m²')).toEqual({ rooms: 2, surface: 27.5 });
    expect(parseRoomsAndSurface('Appartement, 3 pièces, 87 mètres carrés.')).toEqual({ rooms: 3, surface: 87 });
    expect(parseRoomsAndSurface('Studio · 1 pièce · 18 m²')).toEqual({ rooms: 1, surface: 18 });
  });

  it('reads ad URLs', () => {
    expect(parseAdUrl('https://www.leboncoin.fr/ad/locations/3318643430')).toEqual({ category: 'locations', id: '3318643430' });
    expect(parseAdUrl('/ad/ventes_immobilieres/12')).toEqual({ category: 'ventes_immobilieres', id: '12' });
    expect(parseAdUrl('https://www.leboncoin.fr/recherche?category=10')).toBeNull();
  });
});

describe('Leboncoin pages (anonymized fixtures)', () => {
  it('reads real-estate result cards only', () => {
    const results = parseLeboncoinSearch(load(resolve(dir, 'list-search.html')));
    expect(results.map((r) => r.listing.id)).toEqual(['lbc:1000000001', 'lbc:1000000002', 'lbc:1000000003']);
    expect(results[0]!.listing).toEqual({
      id: 'lbc:1000000001',
      url: 'https://www.leboncoin.fr/ad/locations/1000000001',
      title: 'Appartement · 2 pièces · 42m²',
      city: 'Paris',
      postalCode: '75005',
      district: 'Jardin des Plantes',
      price: 1500,
      rooms: 2,
      surface: 42,
    });
    expect(results[2]!.listing).toMatchObject({ city: 'Vincennes', postalCode: '94300', price: 650000 });
    expect(results[2]!.listing.district).toBeUndefined();
  });

  it('reads a listing page, without coordinates', () => {
    expect(parseLeboncoinDetail(load(resolve(dir, 'detail-district.html')))).toEqual({
      id: 'lbc:1000000001',
      url: 'https://www.leboncoin.fr/ad/locations/1000000001',
      title: 'Appartement 2 pièces 42 m²',
      city: 'Paris',
      postalCode: '75005',
      district: 'Jardin des Plantes',
      price: 1500,
      rooms: 2,
      surface: 42,
      energyClass: 'C',
    });
  });

  it('reads the start of the description, for the street it names (GEO-02)', () => {
    const listing = parseLeboncoinDetail(load(resolve(dir, 'detail-street.html')));
    expect(listing?.description).toBe('Lumineux 2 pièces situé rue Monge, à deux pas du métro Censier-Daubenton.');
  });

  it('ignores search pages and non-real-estate ads as listing pages', () => {
    expect(parseLeboncoinDetail(load(resolve(dir, 'list-search.html')))).toBeNull();
    const car = new DOMParser().parseFromString(
      '<link rel="canonical" href="https://www.leboncoin.fr/ad/voitures/1"><div data-qa-id="adview_title">Car</div>',
      'text/html',
    );
    expect(parseLeboncoinDetail(car)).toBeNull();
  });

  it('only reacts to listing-related DOM changes', async () => {
    const records = (mutate: (root: HTMLElement) => void) =>
      new Promise<MutationRecord[]>((done) => {
        const root = document.createElement('div');
        document.body.append(root);
        const observer = new MutationObserver((r) => {
          observer.disconnect();
          done(r);
        });
        observer.observe(root, { childList: true, subtree: true });
        mutate(root);
      });
    expect(affectsLeboncoinListings(await records((r) => r.append(document.createElement('span'))))).toBe(false);
    expect(
      affectsLeboncoinListings(
        await records((r) => (r.innerHTML = '<section><article data-qa-id="aditem_container"></article></section>')),
      ),
    ).toBe(true);
  });
});

// Real pages saved locally (git-ignored): checks the adapter against the live site structure.
let rawPages: string[] = [];
try {
  rawPages = readdirSync(resolve(dir, 'raw')).filter((f) => f.endsWith('.html'));
} catch {
  // No raw pages on this machine (e.g. CI).
}
describe.skipIf(rawPages.length === 0)('real saved Leboncoin pages', () => {
  it.each(rawPages)('parses %s', (file) => {
    const doc = load(resolve(dir, 'raw', file));
    const detail = parseLeboncoinDetail(doc);
    const cards = parseLeboncoinSearch(doc);
    expect(detail !== null || cards.length > 0).toBe(true);
    if (detail) expect(detail.postalCode).toMatch(/^\d{5}$/);
    for (const { listing } of cards) {
      expect(listing.id).toMatch(/^lbc:\d+$/);
      expect(listing.postalCode).toMatch(/^\d{5}$/);
      expect(listing.price).toBeGreaterThan(0);
    }
  });
});
