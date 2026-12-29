import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: {
    include: ['tests/{unit,integration,security}/**/*.test.ts'], fileParallelism: false, globalSetup: 'tests/setup.ts',
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgres://qi@localhost:5544/qi_test',
      DATA_KEY: '11'.repeat(32), APP_ORIGIN: 'http://localhost:3000', ONE_CLICK_API_KEY: '',
    },
  },
});
