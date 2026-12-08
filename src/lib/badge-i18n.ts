/**
 * Badge texts (`badge.*` keys). The content scripts register the badge texts of every language
 * (badge-messages.ts, ~10 KB per language) instead of every text of the settings pages; the
 * settings pages register the full table of the language they load (i18n.ts loadLocale), so they
 * do not ship the badge tables a second time.
 */
import { fill, isLocale, type Locale, type MessageKey } from './i18n-core';

export type BadgeKey = Extract<MessageKey, `badge.${string}`>;

const tables: Partial<Record<Locale, Readonly<Record<string, string>>>> = {};

/** Makes a language's badge texts available to `tb` (a full table of that language works too). */
export function addBadgeMessages(locale: string, table: Readonly<Record<string, string>>): void {
  if (isLocale(locale)) tables[locale] = { ...tables[locale], ...table };
}

/** Translates a badge text; `{name}` placeholders are replaced from `params`. */
export function tb(locale: Locale, key: BadgeKey, params: Record<string, string | number> = {}): string {
  return fill(tables[locale]?.[key] ?? tables.en?.[key] ?? key, params);
}
