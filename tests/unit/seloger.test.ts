// @vitest-environment jsdom
// jsdom (spec-compliant HTML parser): happy-dom drops scripts on the real SeLoger pages.
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { geometryToLocation, parseSelogerDetail } from '@/lib/sites/seloger';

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
      location: { lngLat: [2.3514, 48.8402], approximate: false },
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
    });
  });

  it('ignores unknown geometries', () => {
    expect(geometryToLocation({ type: 'LineString', coordinates: [] }, true)).toBeUndefined();
    expect(geometryToLocation(undefined, true)).toBeUndefined();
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
    const listing = parseSelogerDetail(loadDocument(resolve(rawDir, file)));
    expect(listing?.id).toBeTruthy();
    expect(listing?.location).toBeDefined();
  });
});
