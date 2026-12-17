import { defineConfig, devices } from '@playwright/test';

// The demo is served from the repo root (demo/index.html loads the
// built packages from ../packages/*/dist/ and the deck from
// ../examples/), so the web server serves the whole repo, not just
// demo/. The server builds first: `npm run test:e2e` is
// self-contained — no separate build step.
const PORT = Number(process.env.E2E_PORT ?? 4173);

export default defineConfig({
  testDir: './tests',
  timeout: 30_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  // A retry in CI only: locally a failure should fail loudly and
  // immediately, so the author sees the real failure, not a flake.
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}/demo/`,
    trace: 'retain-on-failure',
  },
  webServer: {
    // Runs from the config file's directory (e2e/), so the paths
    // are relative to it; `npm run build` walks up to the root
    // package.json and runs there.
    command: 'npm run build && node serve.mjs',
    url: `http://127.0.0.1:${PORT}/demo/`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: { E2E_PORT: String(PORT) },
  },
  projects: [
    {
      name: 'desktop',
      testMatch: ['**/interactions.spec.ts', '**/layout-columns.spec.ts', '**/layout-reveal.spec.ts', '**/layout-static.spec.ts', '**/delim-showcase.spec.ts', '**/theme-gradient.spec.ts'],
      use: { viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'mobile',
      testMatch: '**/mobile.spec.ts',
      // iPhone 14 emulation (390px, touch, mobile) but on
      // Chromium: the device descriptor defaults to WebKit, which
      // CI does not install (only Chromium) and which this suite
      // does not need — the tests pin touch behaviour, not the
      // WebKit engine. The iOS WebKit focusout quirk behind
      // issue #278 cannot be produced in any Chromium run.
      use: { ...devices['iPhone 14'], browserName: 'chromium' },
    },
  ],
});
