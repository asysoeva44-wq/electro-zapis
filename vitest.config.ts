import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['shared/**/*.test.ts', 'server/test/**/*.test.ts', 'web/src/**/*.test.{ts,tsx}'],
    environment: 'node',
    environmentMatchGlobs: [['web/src/**', 'jsdom']],
  },
});
