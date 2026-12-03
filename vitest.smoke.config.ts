import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';
// @ts-expect-error plain JavaScript build helper, no types
import { badgeMessages } from './scripts/lib/badge-messages.mjs';

export default defineConfig({
  plugins: [badgeMessages(import.meta.dirname)],
  // Same alias as the app (WXT), for tests importing app modules.
  resolve: { alias: { '@': resolve(import.meta.dirname, 'src') } },
  test: {
    include: ['tests/smoke/**/*.smoke.test.ts'],
    testTimeout: 120_000,
    hookTimeout: 120_000,
    // One browser at a time.
    fileParallelism: false,
  },
});
