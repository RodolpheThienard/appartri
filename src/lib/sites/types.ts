import type { Listing } from '../listing';

/** What a portal adapter provides to the content-script engine (src/lib/content-runner.ts). */
export interface SiteAdapter {
  name: string;
  /** The listing of a listing page, or null on other pages. */
  parseDetail(doc: Document): Listing | null;
  /** Result cards with their listing (search pages, similar listings…). */
  parseSearch(doc: Document): { listing: Listing; card: HTMLElement }[];
  /** True when DOM changes may affect the listings (everything else is ignored). */
  affectsListings(records: readonly MutationRecord[], ownTags: readonly string[]): boolean;
}
