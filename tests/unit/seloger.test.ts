// @vitest-environment jsdom
// jsdom (spec-compliant HTML parser): happy-dom drops scripts on the real SeLoger pages.
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  affectsListings,
  arrondissementPostcode,
  cityFromCardTitle,
  findSelogerCards,
  geometryToLocation,
  locationFromListingUrl,
  parseCardAddress,
  parseSelogerCard,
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
    } else if (doc.getElementById('__UFRN_LIFECYCLE_SERVERREQUEST__')?.textContent?.includes('app_cldp')) {
      const listing = parseSelogerDetail(doc);
      expect(listing?.id).toBeTruthy();
      expect(listing?.location).toBeDefined();
    } else {
      // Other pages (home page…): nothing to score, nothing to crash on.
      expect(parseSelogerDetail(doc)).toBeNull();
      expect(parseSelogerSearch(doc)).toEqual([]);
    }
  });
});

describe('card fallbacks (results rendered without the address line)', () => {
  const card = (html: string) => {
    const doc = new DOMParser().parseFromString(`<div data-testid="classified-card-mfe-X1">${html}</div>`, 'text/html');
    return doc.body.firstElementChild!;
  };

  it('takes the town from the link title and derives the arrondissement postcode', () => {
    const listing = parseSelogerCard(
      'X1',
      card('<a data-testid="card-mfe-covering-link-testid" href="https://www.seloger.com/annonce/location/ile-de-france/paris-75/paris-75000/X1?x=1" title="Appartement à louer - Paris 7ème arrondissement - 2 500 € - 2 pièces, 43,1 m²"></a>'),
    );
    expect(listing).toMatchObject({ id: 'X1', city: 'Paris 7ème arrondissement', postalCode: '75007' });
  });

  it('takes town and postcode from the listing URL', () => {
    const listing = parseSelogerCard(
      'X1',
      card('<a href="https://www.seloger.com/annonce/location/ile-de-france/hauts-de-seine-92/boulogne-billancourt-92100/X1"></a>'),
    );
    expect(listing).toMatchObject({ city: 'boulogne billancourt', postalCode: '92100' });
  });

  it('keeps the address line when present', () => {
    const listing = parseSelogerCard(
      'X1',
      card('<a data-testid="card-mfe-covering-link-testid" href="/annonce/a/b/c/d-75000/X1" title="Studio - Paris 5ème arrondissement - 1 €"></a><div data-testid="cardmfe-description-box-address">Jardin des Plantes, Paris 5ème arrondissement (75005)</div>'),
    );
    expect(listing).toMatchObject({ district: 'Jardin des Plantes', postalCode: '75005' });
  });

  it('maps arrondissements to postcodes', () => {
    expect(arrondissementPostcode('Paris 1er arrondissement')).toBe('75001');
    expect(arrondissementPostcode('Paris 16ème')).toBe('75016');
    expect(arrondissementPostcode('Lyon 3e')).toBe('69003');
    expect(arrondissementPostcode('Marseille 13ème arrondissement')).toBe('13013');
    expect(arrondissementPostcode('Paris 21ème')).toBeUndefined();
    expect(arrondissementPostcode('Vincennes')).toBeUndefined();
  });

  it('reads the town in the link title only', () => {
    expect(cityFromCardTitle('Appartement à louer - Neuilly-sur-Seine - 3 000 € - 3 pièces')).toBe('Neuilly-sur-Seine');
    expect(cityFromCardTitle('Appartement - 3 000 € - 3 pièces')).toBeUndefined();
    expect(locationFromListingUrl('https://www.seloger.com/annonce/location/ile-de-france/paris-75/paris-75000/X1')).toEqual({ city: 'paris' });
  });
});

describe('DOM change filter (keeps the content script idle)', () => {
  const recordsFor = (mutate: (root: HTMLElement) => void): Promise<MutationRecord[]> =>
    new Promise((resolve) => {
      const root = document.createElement('div');
      document.body.append(root);
      const observer = new MutationObserver((records) => {
        observer.disconnect();
        resolve(records);
      });
      observer.observe(root, { childList: true, subtree: true });
      mutate(root);
    });

  it('ignores unrelated changes (carousels, ads)', async () => {
    const records = await recordsFor((root) => root.append(document.createElement('img'), document.createElement('span')));
    expect(affectsListings(records)).toBe(false);
  });

  it('reacts to new result cards, even nested', async () => {
    const records = await recordsFor((root) => {
      const page = document.createElement('section');
      page.innerHTML = '<div><div data-testid="classified-card-mfe-NEW1"></div></div>';
      root.append(page);
    });
    expect(affectsListings(records)).toBe(true);
  });

  it('reacts to replaced embedded data and to removed badges', async () => {
    const script = await recordsFor((root) => {
      const el = document.createElement('script');
      el.id = '__UFRN_FETCHER__';
      root.append(el);
    });
    expect(affectsListings(script)).toBe(true);
    const removed = await recordsFor((root) => {
      const badge = document.createElement('apapartri-card-badge');
      root.append(badge);
      badge.remove();
    });
    expect(affectsListings(removed, ['apapartri-card-badge'])).toBe(true);
  });
});
