import type { LngLat } from './geo';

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
  location?: {
    lngLat: LngLat;
    /** True when the portal only gives an area (blurred address, town center…). */
    approximate: boolean;
  };
}
