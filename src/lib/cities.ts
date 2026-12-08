/**
 * Cities the user can search in. Each city keeps its own places, areas, criteria and map position
 * (profile.ts `CitySettings`); the settings page asks for one on first run and switches between
 * them. A city is available once its data pack exists (COVER-04, data-pack.ts): Paris /
 * Île-de-France and Bordeaux; the other big cities of V2 (COVER-09) are listed as coming soon.
 * To open one: build its pack (scripts/lib/regions.mjs), map it in data-pack.ts `CITY_PACKS`, set
 * `available` here.
 */
import type { MapView } from './profile';

export const CITY_IDS = ['paris', 'lyon', 'marseille', 'toulouse', 'nice', 'nantes', 'montpellier', 'strasbourg', 'bordeaux', 'lille', 'rennes'] as const;
export type CityId = (typeof CITY_IDS)[number];

export interface City {
  id: CityId;
  /** Proper noun, the same in every language. */
  name: string;
  /** Where the map opens the first time the city is picked. */
  view: MapView;
  /** Its data (shops, transit, noise…) ships with the extension or can be fetched. */
  available: boolean;
}

const city = (id: CityId, name: string, lng: number, lat: number, zoom: number, available = false): City => ({
  id,
  name,
  view: { center: [lng, lat], zoom },
  available,
});

export const CITIES: readonly City[] = [
  city('paris', 'Paris · Île-de-France', 2.3522, 48.8566, 11, true),
  city('lyon', 'Lyon', 4.8357, 45.764, 12),
  city('marseille', 'Marseille', 5.3698, 43.2965, 12),
  city('toulouse', 'Toulouse', 1.4442, 43.6047, 12),
  city('nice', 'Nice', 7.262, 43.7102, 12),
  city('nantes', 'Nantes', -1.5536, 47.2184, 12),
  city('montpellier', 'Montpellier', 3.8767, 43.6108, 12),
  city('strasbourg', 'Strasbourg', 7.7521, 48.5734, 12),
  city('bordeaux', 'Bordeaux', -0.5792, 44.8378, 12, true),
  city('lille', 'Lille', 3.0573, 50.6292, 12),
  city('rennes', 'Rennes', -1.6778, 48.1173, 12),
];

export function isCityId(value: unknown): value is CityId {
  return typeof value === 'string' && (CITY_IDS as readonly string[]).includes(value);
}

export function cityById(id: CityId): City {
  return CITIES.find((c) => c.id === id)!;
}
