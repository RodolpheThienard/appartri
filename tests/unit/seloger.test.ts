// @vitest-environment jsdom
// jsdom (spec-compliant HTML parser): happy-dom drops scripts on the real SeLoger pages.
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  findSelogerCards,
  geometryToLocation,
  parseCardAddress,
  parseSelogerDetail,
  parseSelogerSearch,
} from '@/lib/sites/seloger';

const fixturesDir = resolve(import.meta.dirname, '../fixtures/seloger');

function loadDocument(path: string): Document {
  return new DOMParser().parseFromString(readFileSync(path, 'utf8'), 'text/html');
}

describe('SeLoger listing page', () => {
  it('reads a listing with a published address', () => {
    expect(parseSelogerDetail(loadDocument(resolve(fixturesDir, 'detail-point.html')))).toEqual({
      id: 'TESTPOINT0001',
      url: 'https://www.seloger.com/annonce/location/ile-de-france/paris-75/paris-75000/TESTPOINT0001',
      price: 1500,
      surface: 35,
      rooms: 1,
      city: 'Paris 5ème arrondissement',
      postalCode: '75005',
      location: { lngLat: [2.3514, 48.8402], approximate: false, source: 'address' },
      district: 'Test',
    });
  });

  it('uses the center of the area, marked approximate, when the address is hidden', () => {
    const listing = parseSelogerDetail(loadDocument(resolve(fixturesDir, 'detail-area.html')));
    expect(listing?.id).toBe('TESTAREA0002');
    expect(listing?.location?.approximate).toBe(true);
    expect(listing?.location?.lngLat[0]).toBeCloseTo(2.2957, 3);
    expect(listing?.location?.lngLat[1]).toBeCloseTo(48.8480, 3);
  });

  it('returns null on a page without listing data', () => {
    const doc = new DOMParser().parseFromString('<html><body>Search</body></html>', 'text/html');
    expect(parseSelogerDetail(doc)).toBeNull();
  });

  it('returns null on corrupted embedded data', () => {
    const doc = new DOMParser().parseFromString(
      '<script id="__UFRN_LIFECYCLE_SERVERREQUEST__">window["x"]=JSON.parse("{oops");</script>',
      'text/html',
    );
    expect(parseSelogerDetail(doc)).toBeNull();
  });
});

describe('geometryToLocation', () => {
  it('marks a point as approximate when the address is not published', () => {
    expect(geometryToLocation({ type: 'Point', coordinates: [2, 48] }, false)).toEqual({
      lngLat: [2, 48],
      approximate: true,
      source: 'area',
    });
  });

  it('ignores unknown geometries', () => {
    expect(geometryToLocation({ type: 'LineString', coordinates: [] }, true)).toBeUndefined();
    expect(geometryToLocation(undefined, true)).toBeUndefined();
  });
});

describe('SeLoger search results page', () => {
  const doc = () => loadDocument(resolve(fixturesDir, 'list-search.html'));

  it('finds every result card', () => {
    expect([...findSelogerCards(doc()).keys()]).toEqual(['TESTPOINT0001', 'TESTLIST0002', 'TESTLIST0003', 'TESTLIST0004', 'TESTLIST0005']);
  });

  it('reads embedded listings, without coordinates', () => {
    const results = parseSelogerSearch(doc());
    expect(results[1]?.listing).toEqual({
      id: 'TESTLIST0002',
      url: 'https://www.seloger.com/annonce/location/ile-de-france/paris-75/paris-75000/TESTLIST0002',
      price: 2500,
      surface: 43.1,
      rooms: 2,
      city: 'Paris 7ème arrondissement',
      postalCode: '75007',
      district: 'Gros Caillou',
      energyClass: 'E',
    });
    expect(results.every(({ listing }) => listing.location === undefined)).toBe(true);
  });

  it('reads cards missing from the embedded data from their markup', () => {
    const last = parseSelogerSearch(doc()).at(-2)!;
    expect(last.card.dataset.testid).toBe('classified-card-mfe-TESTLIST0004');
    expect(last.listing).toEqual({
      id: 'TESTLIST0004',
      url: 'https://www.seloger.com/annonce/location/ile-de-france/paris-75/paris-75000/TESTLIST0004',
      price: 1800,
      rooms: 3,
      district: 'Mouton Duvernet',
      city: 'Paris 14ème arrondissement',
      postalCode: '75014',
    });
  });

  it('parses card address lines', () => {
    expect(parseCardAddress(' Gros Caillou,  Paris 7ème arrondissement (75007) ')).toEqual({
      district: 'Gros Caillou',
      city: 'Paris 7ème arrondissement',
      postalCode: '75007',
    });
    expect(parseCardAddress('Vincennes (94300)')).toEqual({ city: 'Vincennes', postalCode: '94300' });
    expect(parseCardAddress('Somewhere')).toEqual({ city: 'Somewhere' });
    expect(parseCardAddress('')).toEqual({});
  });

  it('finds no result on a listing page', () => {
    expect(parseSelogerSearch(loadDocument(resolve(fixturesDir, 'detail-point.html')))).toEqual([]);
  });
});

// Real pages saved locally (git-ignored): checks the adapter against the live site structure.
const rawDir = resolve(fixturesDir, 'raw');
let rawPages: string[] = [];
try {
  rawPages = readdirSync(rawDir).filter((f) => f.endsWith('.html'));
} catch {
  // No raw pages on this machine (e.g. CI).
}
describe.skipIf(rawPages.length === 0)('real saved SeLoger pages', () => {
  it.each(rawPages)('parses %s', (file) => {
    const doc = loadDocument(resolve(rawDir, file));
    if (findSelogerCards(doc).size > 0) {
      // Search results: every card gets a listing with at least its town and postcode.
      const results = parseSelogerSearch(doc);
      expect(results.length).toBeGreaterThan(5);
      for (const { listing } of results) {
        expect(listing.id).toBeTruthy();
        expect(listing.postalCode).toMatch(/^\d{5}$/);
      }
    } else {
      const listing = parseSelogerDetail(doc);
      expect(listing?.id).toBeTruthy();
      expect(listing?.location).toBeDefined();
    }
  });
});
