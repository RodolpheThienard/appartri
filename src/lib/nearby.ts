/**
 * What is around a position, asked from the background script (stores, food shops, noise, vibe,
 * density, shops summary): the same lookups the content scripts make for a badge, all at once,
 * for pages that score one listing at a time (saved listings page). Only what the profile uses
 * is asked; a lookup that fails is left out (treated as no data).
 */
import type { LngLat } from './geo';
import type {
  DensityAtResponse,
  EnergyAtResponse,
  MarketAtResponse,
  RisksAtResponse,
  NearestAmenitiesResponse,
  NearestStationResponse,
  Message,
  NearestShopsResponse,
  NearestStoreResponse,
  NoiseAtResponse,
  ShopsSummaryResponse,
  VibeAtResponse,
} from './messages';
import type { Profile } from './profile';
import type { Nearby } from './scoring';

/**
 * `exact`: the building is known (an address, or placed by hand): its energy ratings are asked too.
 * `forSale`: the listing is for sale: the sales nearby are asked too.
 */
export async function fetchNearby(point: LngLat, profile: Profile, send: (message: Message) => Promise<unknown>, exact = false, forSale = false): Promise<Nearby> {
  const ask = <T>(message: Message): Promise<T | undefined> =>
    send(message)
      .then((answer) => (answer ?? undefined) as T | undefined)
      .catch(() => undefined);
  const { criteria, advanced } = profile;
  const [store, shops, amenities, stations, noise, vibe, density, shopsSummary, energy, market, risks] = await Promise.all([
    criteria.supermarket ? ask<NearestStoreResponse>({ type: 'nearest-store', lngLat: point, rule: criteria.supermarket.value }) : undefined,
    criteria.shops ? ask<NearestShopsResponse>({ type: 'nearest-shops', lngLat: point, rule: criteria.shops.value }) : undefined,
    criteria.amenities ? ask<NearestAmenitiesResponse>({ type: 'nearest-amenities', lngLat: point, rule: criteria.amenities.value }) : undefined,
    criteria.stations ? ask<NearestStationResponse>({ type: 'nearest-station', lngLat: point, rule: criteria.stations.value }) : undefined,
    criteria.noise ? ask<NoiseAtResponse>({ type: 'noise-at', lngLat: point }) : undefined,
    criteria.vibe ? ask<VibeAtResponse>({ type: 'vibe-at', lngLat: point }) : undefined,
    ask<DensityAtResponse>({ type: 'density-at', lngLat: point }),
    advanced.lines.nearbyShops !== 'never' || advanced.lines.markets !== 'never' || advanced.lines.nearbyAmenities !== 'never' ? ask<ShopsSummaryResponse>({ type: 'shops-summary', lngLat: point }) : undefined,
    exact && advanced.lines.energy !== 'never' ? ask<EnergyAtResponse>({ type: 'energy-at', lngLat: point }) : undefined,
    forSale && advanced.lines.market !== 'never' ? ask<MarketAtResponse>({ type: 'market-at', lngLat: point }) : undefined,
    advanced.lines.risks !== 'never' ? ask<RisksAtResponse>({ type: 'risks-at', lngLat: point }) : undefined,
  ]);
  return {
    ...(store ? { store } : {}),
    ...(shops ? { shops } : {}),
    ...(amenities ? { amenities } : {}),
    ...(stations ? { stations } : {}),
    ...(noise ? { noise } : {}),
    ...(vibe ? { vibe } : {}),
    ...(density ? { density } : {}),
    ...(shopsSummary ? { shopsSummary } : {}),
    ...(energy ? { energy } : {}),
    ...(market ? { market } : {}),
    ...(risks ? { risks } : {}),
  };
}
