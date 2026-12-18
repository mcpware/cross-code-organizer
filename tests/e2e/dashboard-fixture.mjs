import { test as base, expect } from '@playwright/test';

// The first visit shows release notes only after npm lists this version.
// Dismiss the actual dialog so published builds exercise the same controls.
export const test = base.extend({
  page: async ({ page }, use) => {
    await page.addLocatorHandler(page.locator('#whatsNewModal'), async () => {
      await page.locator('#wnGotIt').click();
    });
    await use(page);
  },
});
export { expect };
