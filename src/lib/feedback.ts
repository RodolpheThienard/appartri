/**
 * Feedback and sharing (settings page): links to the project website, appartri.unimplemented.fr.
 *
 * Feedback pages receive the feedback kind, the extension version and the browser, so a report
 * says which version it is about. Nothing else is sent: no settings, no places, no listings.
 */
export const WEBSITE_URL = 'https://appartri.unimplemented.fr/';

export type FeedbackKind = 'idea' | 'bug';

export interface FeedbackContext {
  version: string;
  /** e.g. "Firefox 140.0". */
  browser?: string;
}

/** Page where the user writes a feature idea or a bug report, prefilled with the context. */
export function feedbackUrl(kind: FeedbackKind, context: FeedbackContext): string {
  const url = new URL('feedback/', WEBSITE_URL);
  url.searchParams.set('type', kind);
  url.searchParams.set('version', context.version);
  if (context.browser) url.searchParams.set('browser', context.browser);
  return url.href;
}

/** "Firefox 140.0" from a user agent string (empty when unknown). */
export function browserLabel(userAgent: string): string {
  // Most specific first: Edge and Chrome user agents also mention Chrome / Safari.
  for (const [token, name] of [['Firefox', 'Firefox'], ['Edg', 'Edge'], ['Chrome', 'Chrome'], ['Version', 'Safari']] as const) {
    const match = new RegExp(`\\b${token}/([\\d.]+)`).exec(userAgent);
    if (match) return `${name} ${match[1]}`;
  }
  return '';
}
