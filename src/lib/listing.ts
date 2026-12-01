import type { LngLat } from './geo';

/**
 * Where a listing's position comes from, from most to least precise:
 * - `address`: the portal publishes the exact point;
 * - `area`: the portal only gives an area (address hidden): we use its center;
 * - `district`: only the district / town is known (search results): geocoded district center.
 * - `manual`: placed on the map by the user (beats every other source).
 */
export type LocationSource = 'address' | 'area' | 'district' | 'manual';

/** A listing as read from a portal page by a site adapter. */
export interface Listing {
  /** Portal-specific stable ID. */
  id: string;
  url?: string;
  title?: string;
  /** Monthly rent or sale price, in euros. */
  price?: number;
  /** Living area in m². */
  surface?: number;
  rooms?: number;
  /** Town / district text as shown on the portal. */
  city?: string;
  postalCode?: string;
  district?: string;
  /** Energy performance class (DPE letter A–G), when the portal gives it. */
  energyClass?: string;
  location?: {
    lngLat: LngLat;
    /** True unless the exact address is known. */
    approximate: boolean;
    source: LocationSource;
  };
}
