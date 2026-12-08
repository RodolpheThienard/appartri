/** Messages between content scripts and the background script. */
import type { LngLat } from './geo';
import type { DistrictQuery, LocateResult } from './locate';
import type { PlacementTarget } from './placements';
import type { NoiseLookup } from './noise';
import type { VibeLookup } from './vibe';
import type { DensityLookup } from './density';
import type { DpeMatch, DpeMatchQuery, EnergyLookup } from './energy';
import type { MarketLookup } from './market';
import type { RisksLookup } from './risks';
import type { StreetHints, StreetLookup } from './street';
import type { AmenitiesLookup, AmenitiesRule } from './amenities';
import type { StationLookup, StationsRule } from './stations';
import type { ShopsLookup, ShopsRule, ShopsSummary } from './shops';
import type { StoreLookup, SupermarketRule } from './supermarkets';

export type Message =
  | { type: 'open-options' }
  /** Opens the saved listings page (badge's "Saved" button). */
  | { type: 'open-listings' }
  | { type: 'locate-district'; query: DistrictQuery }
  /** Opens the settings map to place a listing by hand. */
  | { type: 'place-listing'; target: PlacementTarget }
  /** Opens the settings map around a listing, with the shops nearby. */
  | { type: 'view-around'; target: PlacementTarget }
  /** Nearest grocery store matching the rule (the store list lives in the background). */
  | { type: 'nearest-store'; lngLat: LngLat; rule: SupermarketRule }
  /** Nearest food shop of each kind in the rule (same shop file). */
  | { type: 'nearest-shops'; lngLat: LngLat; rule: ShopsRule }
  /** Nearest park, pharmacy… of each kind in the rule (same file). */
  | { type: 'nearest-amenities'; lngLat: LngLat; rule: AmenitiesRule }
  /** Nearest metro, RER or tram station of the lines in the rule (stations file). */
  | { type: 'nearest-station'; lngLat: LngLat; rule: StationsRule }
  /** Nearest grocery store and food shop of each kind (information line). */
  | { type: 'shops-summary'; lngLat: LngLat }
  /** Road / rail noise band at a position (the noise map lives in the background). */
  | { type: 'noise-at'; lngLat: LngLat }
  /** Bars and places to eat around a position (the vibe map lives in the background). */
  | { type: 'vibe-at'; lngLat: LngLat }
  /** Population density around a position (information; the map lives in the background). */
  | { type: 'density-at'; lngLat: LngLat }
  /** Recorded energy ratings of the building at an exact position (ADEME, online). */
  | { type: 'energy-at'; lngLat: LngLat }
  /** A street or station the listing names, near the portal's estimate (Géoplateforme, online). */
  | { type: 'locate-street'; hints: StreetHints; postalCode?: string; near: LngLat }
  /** The building of the listing's energy rating, near the portal's estimate (ADEME, online). */
  | { type: 'locate-dpe'; query: DpeMatchQuery }
  /** Flats sold in the cadastral section of a position (DVF, online). */
  | { type: 'market-at'; lngLat: LngLat }
  /** Natural and technological risks at a position (Géorisques, online). */
  | { type: 'risks-at'; lngLat: LngLat };

export type LocateDistrictResponse = LocateResult;
/** Null when the store list could not be loaded. */
export type NearestStoreResponse = StoreLookup | null;
/** Null when the shop file could not be loaded. */
export type NearestShopsResponse = ShopsLookup | null;
export type ShopsSummaryResponse = ShopsSummary | null;
export type NearestAmenitiesResponse = AmenitiesLookup | null;
export type NearestStationResponse = StationLookup | null;
/** Null when the noise map could not be loaded. */
export type NoiseAtResponse = NoiseLookup | null;
/** Null when the vibe map could not be loaded. */
export type VibeAtResponse = VibeLookup | null;
/** Null when the density map could not be loaded. */
export type DensityAtResponse = DensityLookup | null;
export type EnergyAtResponse = EnergyLookup;
export type LocateStreetResponse = StreetLookup;
export type LocateDpeResponse = DpeMatch;
export type MarketAtResponse = MarketLookup;
export type RisksAtResponse = RisksLookup;

export function isMessage(value: unknown): value is Message {
  if (typeof value !== 'object' || value === null) return false;
  const message = value as { type?: unknown; query?: unknown; target?: unknown };
  switch (message.type) {
    case 'open-options':
    case 'open-listings':
      return true;
    case 'locate-district':
      return typeof message.query === 'object' && message.query !== null;
    case 'place-listing':
    case 'view-around':
      return typeof message.target === 'object' && message.target !== null;
    case 'noise-at':
    case 'vibe-at':
    case 'density-at':
    case 'shops-summary':
    case 'energy-at':
    case 'market-at':
    case 'risks-at':
      return Array.isArray((value as { lngLat?: unknown }).lngLat);
    case 'locate-dpe':
      return typeof (value as { query?: unknown }).query === 'object' && (value as { query?: unknown }).query !== null;
    case 'locate-street':
      return Array.isArray((value as { near?: unknown }).near) && typeof (value as { hints?: unknown }).hints === 'object';
    case 'nearest-store':
    case 'nearest-shops':
    case 'nearest-amenities':
    case 'nearest-station':
      return Array.isArray((value as { lngLat?: unknown }).lngLat) && typeof (value as { rule?: unknown }).rule === 'object';
    default:
      return false;
  }
}
