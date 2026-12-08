import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: process.env.STELLO_DB_TEST === '1' ? ['tests/**/*.test.ts'] : ['tests/unit/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 20000,
    hookTimeout: 30000,
  },
});
