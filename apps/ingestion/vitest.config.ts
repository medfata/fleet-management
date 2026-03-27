import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals:     false,
    environment: 'node',
    include:     ['tests/**/*.test.ts'],
    testTimeout: 10_000,
    hookTimeout: 10_000,
    reporters:   ['verbose'],
    coverage: {
      provider: 'v8',
      include:  ['src/**/*.ts'],
      exclude:  ['src/server.ts'],
    },
  },
  resolve: {
    // Allow importing .js extensions (Node ESM compat)
    extensions: ['.ts', '.js'],
  },
});
