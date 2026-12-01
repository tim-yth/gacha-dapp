import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['shared/**/*.test.ts', 'server/**/*.test.ts', 'test/**/*.test.ts'],
    environment: 'node',
    // Exact-enumeration and simulation tests are CPU heavy when run in parallel.
    testTimeout: 60_000,
  },
})
