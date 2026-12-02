import type { LngLat } from './geo';

/**
 * Where a listing's position comes from, from most to least precise:
 * - `address`: the portal publishes the exact point;
 * - `area`: the portal only gives an area (address hidden): we use its center;
 * - `dpe`: the building of an energy rating matching the listing's (surface, consumption), near the
 *   portal's estimate (GEO-03): exact when matched on the consumption figure;
 * - `street`: a street or station named in the listing text, near the portal's estimate (GEO-02);
 * - `district`: only the district / town is known (search results): geocoded district center.
 * - `manual`: placed on the map by the user (beats every other source).
 */
export type LocationSource = 'address' | 'dpe' | 'area' | 'street' | 'district' | 'manual';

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
  /** Energy consumption figure of the DPE (kWh/m²/year, primary energy), when the portal gives it. */
  energyValue?: number;
  /** Description text (listing pages), read for the street it names; never stored. */
  description?: string;
  location?: {
    lngLat: LngLat;
    /** True unless the exact address is known. */
    approximate: boolean;
    source: LocationSource;
    /** Street or station (`street`), or address (`dpe`) the position comes from. */
    label?: string;
  };
}
