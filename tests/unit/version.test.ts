import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('versionnage', () => {
  const version = read('VERSION').trim();

  it('VERSION est au format semver', () => {
    expect(version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('package.json (donc manifest.json) a la même version que VERSION', () => {
    expect(JSON.parse(read('package.json')).version).toBe(version);
  });

  it('le CHANGELOG contient une entrée pour cette version', () => {
    expect(read('CHANGELOG.md')).toContain(`## [${version}]`);
  });
});
