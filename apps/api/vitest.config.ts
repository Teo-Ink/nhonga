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
    // QA-03: `pnpm test:coverage` (CI uploads the report). The floor sits two
    // points under the 7 Dec 2026 baseline (lines 61%, statements 59%,
    // branches 51%, functions 51%), so it stops a slide, not a refactor. Raise
    // it when the numbers rise; it needs the database tests to be reached.
    coverage: {
      provider: 'v8',
      thresholds: { lines: 59, statements: 57, branches: 48, functions: 49 },
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/main.ts', 'src/openapi/**', 'src/db/schema/**'],
      reporter: ['text-summary', 'json-summary', 'html'],
      reportsDirectory: 'coverage',
    },
  },
});
