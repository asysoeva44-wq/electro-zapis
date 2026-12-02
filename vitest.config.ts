import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['shared/**/*.test.ts', 'server/test/**/*.test.ts', 'web/src/**/*.test.{ts,tsx}'],
    environment: 'node',
    // PGlite and jsdom workers are memory-hungry; more than two in parallel ran out of memory locally
    maxWorkers: 2,
    minWorkers: 1,
    testTimeout: 30000,
    hookTimeout: 30000,
    environmentMatchGlobs: [['web/src/**', 'jsdom']],
  },
});
