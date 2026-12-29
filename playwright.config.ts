import { defineConfig, devices } from '@playwright/test';

// E2E runs the real Next app against a mocked backend (requests to E2E_API_URL are intercepted in each test),
// so it needs no credentials or network. The fake host never resolves: any unmocked call fails loudly.
export const E2E_API_URL = 'http://api.e2e.test/api';
const PORT = 3100;

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `npx next dev -p ${PORT}`,
    url: `http://localhost:${PORT}/auth/login`,
    timeout: 180_000,
    reuseExistingServer: false, // always our own server, with the mocked API URL
    env: { NEXT_PUBLIC_API_URL: E2E_API_URL, NEXT_DIST_DIR: '.next-e2e', NEXT_PUBLIC_CLAIMS_MOCK: 'false' },
  },
});
