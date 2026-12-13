import { defineConfig, devices } from '@playwright/test';

import { GATEWAY_URL } from './e2e/fake-backend';

const PORT = 4173;
const CI = Boolean(process.env['CI']);

/**
 * Smoke tests of the production bundle (`vite build` + `vite preview` with the production CSP)
 * across engines and viewports. The API and the payment gateway are faked with page.route.
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  reporter: CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: 'es-CO',
    timezoneId: 'America/Bogota',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure'
  },
  projects: [
    // Reference device of the test: iPhone SE (375×667), Safari's engine
    { name: 'iphone-se', use: { ...devices['iPhone SE (3rd gen)'] } },
    { name: 'pixel-7', use: { ...devices['Pixel 7'] } },
    { name: 'desktop-chrome', use: { ...devices['Desktop Chrome'] } },
    { name: 'desktop-firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'desktop-safari', use: { ...devices['Desktop Safari'] } }
  ],
  webServer: {
    command: `npm run build && npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !CI,
    timeout: 120_000,
    // Real environment variables win over .env.local: the bundle talks to the fake gateway
    env: {
      VITE_PAYMENT_GATEWAY_URL: GATEWAY_URL,
      VITE_PAYMENT_GATEWAY_PUBLIC_KEY: 'pub_test_e2e'
    }
  }
});
