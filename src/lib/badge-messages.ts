/**
 * Registers the badge texts of every language, cut from src/locales/*.json at build time
 * (scripts/lib/badge-messages.mjs). Imported by the content scripts (content-runner.ts) and the
 * unit tests; the settings pages get them from their full language table instead.
 */
import messages from 'virtual:badge-messages';
import { addBadgeMessages } from './badge-i18n';

for (const [locale, table] of Object.entries(messages)) addBadgeMessages(locale, table);
