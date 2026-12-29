import { defineConfig, devices } from '@playwright/test';
const url = process.env.BASE_URL ?? 'http://localhost:3000', hosted = Boolean(process.env.BASE_URL);
export default defineConfig({
  testDir: 'tests/e2e', reporter: 'line', timeout: 60_000,
  use: { baseURL: url, launchOptions: process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}, proxy: hosted && process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined },
  projects: [{ name: 'desktop', use: devices['Desktop Chrome'], testIgnore: hosted ? /journeys/ : /hosted/ }, { name: 'mobile', use: devices['Pixel 7'], testMatch: /public/ }],
});
