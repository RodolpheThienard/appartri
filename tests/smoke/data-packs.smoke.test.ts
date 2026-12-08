/**
 * City data packs (COVER-04): the website serves the manifest of this tree, and every file it
 * lists, intact (the extension refuses a file whose SHA-256 differs). Catches a pack rebuilt but
 * not published (npm run site:publish), or a broken GitHub Pages deployment.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DATA_BASE, sanitizeManifest, type DataManifest } from '@/lib/data-pack';

const local = JSON.parse(readFileSync('website/data/v1/manifest.json', 'utf8')) as DataManifest;

describe('data packs on the website', () => {
  it('serves the manifest of this tree', async () => {
    const response = await fetch(`${DATA_BASE}/manifest.json`, { cache: 'no-store' });
    expect(response.ok).toBe(true);
    expect(sanitizeManifest(await response.json())).toEqual(sanitizeManifest(local));
  });

  it('serves every pack file intact', async () => {
    for (const [pack, { files }] of Object.entries(local.packs) as [string, NonNullable<DataManifest['packs']['idf']>][]) {
      for (const [name, file] of Object.entries(files)) {
        const response = await fetch(`${DATA_BASE}/${pack}/${name}`, { cache: 'no-store' });
        expect(response.ok, `${pack}/${name}`).toBe(true);
        const bytes = new Uint8Array(await response.arrayBuffer());
        expect(createHash('sha256').update(bytes).digest('hex'), `${pack}/${name}`).toBe(file!.sha256);
      }
    }
  });
});
