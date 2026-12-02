/**
 * Badge texts only (`badge.*` keys), for the content scripts: the portals' pages load these
 * (~10 KB per language) instead of every text of the settings pages. The tables are cut from
 * src/locales/*.json at build time (scripts/lib/badge-messages.mjs).
 */
import messages from 'virtual:badge-messages';
import { fill, type Locale, type MessageKey } from './i18n-core';

export type BadgeKey = Extract<MessageKey, `badge.${string}`>;

/** Translates a badge text; `{name}` placeholders are replaced from `params`. */
export function tb(locale: Locale, key: BadgeKey, params: Record<string, string | number> = {}): string {
  return fill(messages[locale]?.[key] ?? messages.en[key] ?? key, params);
}
