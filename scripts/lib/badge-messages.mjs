/**
 * Vite plugin: `virtual:badge-messages` holds the `badge.*` texts of every src/locales/*.json, so
 * the content scripts ship those only (see src/lib/badge-i18n.ts).
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ID = 'virtual:badge-messages';

export function badgeMessages(root) {
  const dir = join(root, 'src/locales');
  return {
    name: 'appartri-badge-messages',
    resolveId: (source) => (source === ID ? `\0${ID}` : null),
    load(id) {
      if (id !== `\0${ID}`) return null;
      const tables = {};
      for (const name of readdirSync(dir).filter((file) => file.endsWith('.json'))) {
        const file = join(dir, name);
        this.addWatchFile?.(file);
        const all = JSON.parse(readFileSync(file, 'utf8'));
        tables[name.replace(/\.json$/, '')] = Object.fromEntries(Object.entries(all).filter(([key]) => key.startsWith('badge.')));
      }
      return `export default ${JSON.stringify(tables)};`;
    },
  };
}
