import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript build helper, no types
import { patchWorker } from '../../scripts/lib/maplibre-worker.mjs';

describe("MapLibre's worker in the extension", () => {
  it('has no dynamic import nor eval left (flagged by the add-on validator)', () => {
    const patched: string = patchWorker(readFileSync('node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs', 'utf8'));
    expect(patched).not.toMatch(/\bimport\(|globalThis\.eval/);
    expect(() => patchWorker('nothing to patch')).toThrow(/expected 2 imports/);
  });
});
