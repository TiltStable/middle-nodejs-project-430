import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    setupFiles: ['./tests/setup-env.ts'],
    // DB test files run migrate() on a shared database; the drizzle migrator
    // has no advisory lock, so parallel files would race "table exists" on CI
    fileParallelism: false,
  },
});
