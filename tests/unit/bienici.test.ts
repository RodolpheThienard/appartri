// @vitest-environment jsdom
// jsdom: spec-compliant HTML parser, as for the other portals' pages.
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  affectsBieniciListings,
  parseAddress,
  parseAnnonceUrl,
  parseBieniciDetail,
  parseBieniciSearch,
} from '@/lib/sites/bienici';

const dir = resolve(import.meta.dirname, '../fixtures/bienici');
const load = (path: string) => new DOMParser().parseFromString(readFileSync(path, 'utf8'), 'text/html');

describe("Bien'ici text helpers", () => {
  it('reads postcode, town and district', () => {
    expect(parseAddress('75016 Paris 16e (Chaillot)')).toEqual({ city: 'Paris 16e', postalCode: '75016', district: 'Chaillot' });
    expect(parseAddress('75016 Paris 16e (Passy - Maison de la Radio - Muette-Sud)')).toEqual({
      city: 'Paris 16e',
      postalCode: '75016',
      district: 'Passy - Maison de la Radio - Muette-Sud',
    });
    expect(parseAddress('92380 Garches')).toEqual({ city: 'Garches', postalCode: '92380' });
    expect(parseAddress('Paris 16e')).toEqual({ city: 'Paris 16e' });
    expect(parseAddress('')).toEqual({});
  });

  it('reads listing URLs', () => {
    expect(parseAnnonceUrl('https://www.bienici.com/annonce/location/paris-16e/appartement/2pieces/apimo-87516115')).toBe(
      'apimo-87516115',
    );
    expect(parseAnnonceUrl('/annonce/vente/vincennes/maison/5pieces/ag751890-560479241?q=%2Frecherche')).toBe('ag751890-560479241');
    expect(parseAnnonceUrl('https://www.bienici.com/recherche/location/paris-75000')).toBeNull();
  });
});

describe("Bien'ici pages (anonymized fixtures)", () => {
  it('reads result cards', () => {
    const results = parseBieniciSearch(load(resolve(dir, 'list-search.html')));
    expect(results.map((r) => r.listing.id)).toEqual(['bienici:test-agency-0001', 'bienici:test-agency-0002', 'bienici:test-agency-0003']);
    expect(results[0]!.listing).toEqual({
      id: 'bienici:test-agency-0001',
      url: 'https://www.bienici.com/annonce/location/paris/appartement/test-agency-0001',
      title: 'Appartement 2 pièces 38 m²',
      city: 'Paris 5e',
      postalCode: '75005',
      district: 'Jardin des Plantes',
      price: 1500,
      rooms: 2,
      surface: 38,
    });
    expect(results[2]!.listing).toMatchObject({ city: 'Vincennes', postalCode: '94300', price: 2900 });
    expect(results[2]!.listing.district).toBeUndefined();
  });

  it('reads an open listing page, without coordinates', () => {
    const doc = load(resolve(dir, 'detail-district.html'));
    expect(parseBieniciDetail(doc)).toEqual({
      id: 'bienici:test-agency-0001',
      url: 'https://www.bienici.com/annonce/location/paris-5e/appartement/2pieces/test-agency-0001',
      title: 'Location appartement 2 pièces 38 m²',
      city: 'Paris 5e',
      postalCode: '75005',
      district: 'Jardin des Plantes',
      price: 1500,
      rooms: 2,
      surface: 37.6,
      energyClass: 'D',
      energyValue: 172,
    });
    // The results stay under the listing page: still read as cards.
    expect(parseBieniciSearch(doc)).toHaveLength(1);
  });

  it('finds no listing page on search pages', () => {
    expect(parseBieniciDetail(load(resolve(dir, 'list-search.html')))).toBeNull();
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
    expect(affectsBieniciListings(await records((r) => r.append(document.createElement('span'))))).toBe(false);
    expect(
      affectsBieniciListings(await records((r) => (r.innerHTML = '<div><div class="adOverview" data-realestateadid="x"></div></div>'))),
    ).toBe(true);
    expect(affectsBieniciListings(await records((r) => (r.innerHTML = '<div class="detailedSheetContainer"></div>')))).toBe(true);
    // Our own badges: added by us (no new pass), removed by the portal (draw them again).
    expect(affectsBieniciListings(await records((r) => r.append(document.createElement('appartri-card-badge'))), ['appartri-card-badge'])).toBe(
      false,
    );
    expect(
      affectsBieniciListings(
        await records((r) => {
          const badge = document.createElement('appartri-card-badge');
          r.append(badge);
          badge.remove();
        }),
        ['appartri-card-badge'],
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
describe.skipIf(rawPages.length === 0)("real saved Bien'ici pages", () => {
  it.each(rawPages)('parses %s', (file) => {
    const doc = load(resolve(dir, 'raw', file));
    const detail = parseBieniciDetail(doc);
    const cards = parseBieniciSearch(doc);
    expect(detail !== null || cards.length > 0).toBe(true);
    if (detail) {
      expect(detail.id).toMatch(/^bienici:.+/);
      expect(detail.postalCode).toMatch(/^\d{5}$/);
      expect(detail.price).toBeGreaterThan(0);
    }
    for (const { listing } of cards) {
      expect(listing.id).toMatch(/^bienici:.+/);
      expect(listing.postalCode).toMatch(/^\d{5}$/);
      expect(listing.price).toBeGreaterThan(0);
    }
  });
});
