import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      // Resolve the workspace package to source, so tests run without a build step.
      '@nhonga/shared': fileURLToPath(
        new URL('../../packages/shared/src/index.ts', import.meta.url),
      ),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // The database tests gate the deploy since CI-02. Five seconds (the
    // default) is tight for a test that signs in, posts and exports on a busy
    // shared runner: one timed out on a cold machine. A hung test still fails.
    testTimeout: 15_000,
    // QA-03: `pnpm test:coverage` (CI uploads the report). No threshold yet:
    // the first runs set the baseline.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/main.ts', 'src/openapi/**', 'src/db/schema/**'],
      reporter: ['text-summary', 'json-summary', 'html'],
      reportsDirectory: 'coverage',
    },
  },
});
