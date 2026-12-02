#!/usr/bin/env node
/**
 * Re-encodes gradient maps (8-bit grayscale PNGs) with the smallest lossless encoding of
 * scripts/lib/png.mjs, without their sources. With `--under <fine.png>` (noise maps): first clears
 * the pixels that finer map covers (its .json beside it gives both georeferences).
 *
 * Usage: node scripts/repack-png.mjs [--under <fine.png>] <map.png>…
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { clearCovered, grayPng, readGrayPng } from './lib/png.mjs';

const { values, positionals } = parseArgs({ options: { under: { type: 'string' } }, allowPositionals: true });
/** The image, with its georeference (the .json beside it) when clearing is asked. */
const grid = (png, georeferenced) => ({ ...(georeferenced ? JSON.parse(readFileSync(png.replace(/\.png$/, '.json'), 'utf8')) : {}), ...readGrayPng(readFileSync(png)) });
const fine = values.under ? grid(values.under, true) : null;
for (const file of positionals) {
  const before = readFileSync(file).length;
  const map = grid(file, fine !== null);
  const cleared = fine ? clearCovered(map, fine) : 0;
  const png = grayPng(map.width, map.height, map.data);
  writeFileSync(file, png);
  console.log(`${file}: ${Math.round(before / 1024)} → ${Math.round(png.length / 1024)} KB${fine ? `, ${cleared} pixels left to ${values.under}` : ''}`);
}
