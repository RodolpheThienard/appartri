#!/usr/bin/env node
/**
 * Writes website/data/v1/manifest.json: every city data pack (one folder per pack) with the size
 * and SHA-256 of its files (src/lib/data-pack.ts checks downloads against it). A pack keeps its
 * date while its files are unchanged, else gets today's.
 *
 * Run after rebuilding a pack, then publish the website (npm run site:publish) BEFORE releasing
 * an extension that needs it.
 * Usage: npm run data:manifest
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const DIR = resolve(import.meta.dirname, '../website/data/v1');
const OUT = join(DIR, 'manifest.json');
const previous = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')).packs : {};
const today = new Date().toISOString().slice(0, 10);

const packs = {};
for (const pack of readdirSync(DIR).sort()) {
  const dir = join(DIR, pack);
  if (!statSync(dir).isDirectory()) continue;
  const files = {};
  for (const name of readdirSync(dir).sort()) {
    if (!/^[a-z-]+\.(json|png)$/.test(name)) continue;
    const bytes = readFileSync(join(dir, name));
    files[name] = { size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
  }
  const unchanged = JSON.stringify(previous[pack]?.files) === JSON.stringify(files);
  packs[pack] = { date: unchanged ? previous[pack].date : today, files };
  const total = Object.values(files).reduce((sum, file) => sum + file.size, 0);
  console.log(`${pack}: ${Object.keys(files).length} files, ${(total / 1e6).toFixed(2)} MB${unchanged ? '' : ' (updated)'}`);
}
writeFileSync(OUT, `${JSON.stringify({ packs }, null, 2)}\n`);
