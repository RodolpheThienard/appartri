import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('versioning', () => {
  const version = read('VERSION').trim();

  it('VERSION is semver', () => {
    expect(version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('package.json (hence manifest.json) has the same version as VERSION', () => {
    expect(JSON.parse(read('package.json')).version).toBe(version);
  });

  it('the CHANGELOG has an entry for this version', () => {
    expect(read('CHANGELOG.md')).toContain(`## [${version}]`);
  });
});
