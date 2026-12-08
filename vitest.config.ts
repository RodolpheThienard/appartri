import { defineConfig } from 'vitest/config';
import { WxtVitest } from 'wxt/testing/vitest-plugin';
// @ts-expect-error plain JavaScript build helper, no types
import { badgeMessages } from './scripts/lib/badge-messages.mjs';

export default defineConfig({
  plugins: [WxtVitest(), badgeMessages(import.meta.dirname)],
  test: {
    include: ['tests/unit/**/*.test.ts'],
    // Badge texts, as the content scripts register them.
    setupFiles: ['src/lib/badge-messages.ts'],
  },
});
