const { chromium } = require('playwright');
const path = require('path');
process.chdir('/home/nicole/MyGithub/claude-code-organizer');
(async () => {
  const browser = await chromium.launch({ headless: false });
  const page = await browser.newPage();
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('http://localhost:3847', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);

  const secBtn = await page.$('#securityScanBtn');
  if (secBtn) {
    await secBtn.click();
    await page.waitForTimeout(1500);
    await page.screenshot({ path: '/tmp/cco-security.png' });
    console.log('security saved');
    const closeBtn = await page.$('#securityClose');
    if (closeBtn) await closeBtn.click();
    await page.waitForTimeout(500);
  } else {
    console.log('no security btn');
  }

  const hdr = await page.$('.s-scope-hdr[data-scope-id="-home-nicole-CompanyRepo-ai-security-control-plane"]');
  if (hdr) { await hdr.click(); await page.waitForTimeout(1000); }
  await page.screenshot({ path: '/tmp/cco-scope-view.png' });
  console.log('scope view saved');
  await browser.close();
})();
