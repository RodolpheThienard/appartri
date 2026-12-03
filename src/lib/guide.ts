/**
 * Getting-started guide of the settings page (first run): what a new user needs before the badges
 * say something on the portals. Pure part, shared by the settings page and the tests.
 */
import type { Profile } from './profile';

export interface GuideSteps {
  /** The extension may read the listing sites (optional host permission on Firefox MV3). */
  access: boolean;
  /** A place to be near, or an area. */
  place: boolean;
  /** At least one listing criterion (budget, surface, noise…). */
  criteria: boolean;
}

export function guideSteps(profile: Pick<Profile, 'places' | 'zones' | 'criteria'>, access: boolean): GuideSteps {
  return {
    access,
    place: profile.places.length + profile.zones.length > 0,
    criteria: Object.values(profile.criteria).some(Boolean),
  };
}

/** Enough for useful badges: access to the sites, and something to score against. */
export const guideComplete = (steps: GuideSteps) => steps.access && (steps.place || steps.criteria);

/**
 * Shown on opening when the user did not close it and something is missing: a user who already
 * set Appartri up does not see it after an update.
 */
export const showGuideOnOpen = (steps: GuideSteps, hidden: boolean) => !hidden && !guideComplete(steps);

/** Where the last step sends the user: each portal's home page. */
export const PORTAL_LINKS = [
  ['SeLoger', 'https://www.seloger.com/'],
  ['Leboncoin', 'https://www.leboncoin.fr/'],
  ['Bien’ici', 'https://www.bienici.com/'],
] as const;
