import { defineConfig } from '@playwright/test';

// Test servers set HOME to their own fixture. Do not let the caller's
// overrides redirect inventory reads and edits to a real installation.
for (const key of ['CODEX_HOME', 'XDG_CONFIG_HOME', 'DSH_HOME', 'DSH_AGENTS_HOME', 'OPENCODE_CONFIG', 'OPENCODE_CONFIG_DIR']) {
  delete process.env[key];
}

export default defineConfig({
  testDir: '.',
  timeout: 30000,
  retries: 0,
  workers: 1,
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
  ],
  use: {
    headless: process.env.HEADED !== '1',
    launchOptions: { slowMo: 50 },
    // Reuse single browser, close pages between tests
    contextOptions: { ignoreHTTPSErrors: true },
  },
});
