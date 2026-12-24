import { defineConfig } from '@playwright/test';

// Runs the page against a real network: testnet by default, or NETWORK=local for the private
// network CI starts in Docker (after `NETWORK=local npm run deploy`).
const network = process.env.NETWORK || 'testnet';

export default defineConfig({
  testDir: 'tests/browser',
  timeout: 420_000,
  expect: { timeout: 120_000 }, // each step waits for real transactions to settle
  workers: 1,
  retries: 0,
  use: {
    baseURL: 'http://localhost:5199',
    viewport: { width: 1360, height: 800 },
    actionTimeout: 120_000,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npx vite --port 5199 --strictPort --bypass-lock',
    env: { VITE_NETWORK: network },
    url: 'http://localhost:5199',
    reuseExistingServer: false,
  },
});
