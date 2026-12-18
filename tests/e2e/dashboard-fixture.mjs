import { test as base, expect } from '@playwright/test';
import { createRequire } from 'node:module';

const { version } = createRequire(import.meta.url)('../../package.json');

// Exercise normal dashboard use after the first visit. The packed CLI smoke
// test handles the real release dialog in a fresh browser context.
export const test = base.extend({
  page: async ({ page }, use) => {
    await page.addInitScript(current => {
      localStorage.setItem('cco-last-seen-version', current);
    }, version);
    await use(page);
  },
});
export { expect };
