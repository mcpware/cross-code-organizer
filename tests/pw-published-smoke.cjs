/**
 * Smoke test for published npm version — verifies core functionality works
 * Run: node tests/pw-published-smoke.cjs <installed bin/cli.mjs> [previous bin/cli.mjs]
 */
const { chromium } = require('@playwright/test');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { mkdtemp, mkdir, writeFile, readFile, rm } = require('node:fs/promises');
const { join, resolve } = require('node:path');
const { tmpdir } = require('node:os');
const { version } = require('../package.json');

async function withDashboard(cli, home, check) {
  const child = spawn(process.execPath, [resolve(cli), '--no-open', '--port', '0'], {
    cwd: home,
    env: { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: join(home, '.codex'),
      DSH_HOME: join(home, '.dsh'), DSH_AGENTS_HOME: join(home, '.agents'),
      XDG_CONFIG_HOME: join(home, '.config'), CCO_NO_OPEN: '1' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  try {
    const url = await new Promise((ok, fail) => {
      const timer = setTimeout(() => fail(new Error('Dashboard startup timed out')), 10000);
      timer.unref();
      child.once('error', fail);
      child.once('exit', code => { clearTimeout(timer); fail(new Error('Unexpected exit ' + code)); });
      let output = '';
      child.stdout.on('data', chunk => {
        output += chunk;
        const match = output.match(/running at http:\/\/localhost:(\d+)/);
        if (match) { clearTimeout(timer); ok('http://127.0.0.1:' + match[1]); }
      });
    });
    await check(url);
  } finally {
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      const done = once(child, 'exit');
      child.kill('SIGTERM');
      await done;
    }
  }
}

async function browserCheck(url, home) {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.addLocatorHandler(page.locator('#whatsNewModal'), async () => {
    await page.locator('#wnGotIt').click();
  });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  let passed = 0, failed = 0;

  function ok(name) { passed++; console.log(`  ✅ ${name}`); }
  function fail(name, reason) { failed++; console.log(`  ❌ ${name}: ${reason}`); }

  try {
    await page.goto(url);
    await page.locator("#loading").waitFor({ state: "hidden" });

    // ═══ 1: Dashboard loads ═══
    console.log('TEST 1: Dashboard loads');
    const title = await page.title();
    if (title.includes('Cross-Code Organizer (CCO)')) ok('title correct: ' + title);
    else fail('title', title);

    // ═══ 2: Sidebar scope tree ═══
    console.log('\nTEST 2: Sidebar scope tree');
    const globalNode = page.locator('.s-nm:has-text("Global")').first();
    if (await globalNode.isVisible()) ok('Global scope visible');
    else fail('Global scope', 'not visible');

    // ═══ 3: Items load ═══
    console.log('\nTEST 3: Items load');
    const scanData = await page.evaluate(() => fetch('/api/scan').then(r => r.json()));
    const itemCount = scanData.items?.length || 0;
    if (itemCount > 0) ok(`${itemCount} items discovered`);
    else fail('items', '0 items');

    // ═══ 4: MCP servers discovered ═══
    console.log('\nTEST 4: MCP servers');
    const mcpItems = scanData.items?.filter(i => i.category === 'mcp') || [];
    if (mcpItems.length > 0) ok(`${mcpItems.length} MCP servers found`);
    else fail('MCP', '0 servers');

    // ═══ 5: File content API (Issue #12 fix) ═══
    console.log('\nTEST 5: File content API (Issue #12)');
    const fileItem = scanData.items?.find(i => i.path && i.category === 'skill');
    if (fileItem) {
      const resp = await page.evaluate(async (p) => {
        return fetch(`/api/file-content?path=${encodeURIComponent(p)}`).then(r => r.json());
      }, fileItem.openPath || join(fileItem.path, "SKILL.md"));
      if (resp.ok || resp.content !== undefined) ok('file-content works for: ' + fileItem.name);
      else fail('file-content', resp.error || 'no content');
    } else {
      fail('fixture', 'no skill items to test');
    }

    // ═══ 6: Export API accepts absolute path (Issue #12 fix) ═══
    console.log('\nTEST 6: Export API (Issue #12)');
    const exportResp = await page.evaluate(async exportDir => {
      return fetch('/api/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ exportDir }),
      }).then(r => r.json());
    }, join(home, 'export'));
    if (exportResp.ok) ok('export works with absolute path');
    else fail('export', exportResp.error);

    // ═══ 7: claudeJsonProjectKey present (Issue #11 fix) ═══
    console.log('\nTEST 7: claudeJsonProjectKey (Issue #11)');
    const claudeJsonItems = mcpItems.filter(i => i.fileName === '.claude.json');
    const withKey = claudeJsonItems.filter(i => i.claudeJsonProjectKey);
    if (!withKey.some(i => i.claudeJsonProjectKey === join(home, 'fixture-repo'))) fail('project MCP', 'missing project key');
    else ok(`${claudeJsonItems.length} .claude.json servers, ${withKey.length} with projectKey`);

    // ═══ 8: Security scan works ═══
    console.log('\nTEST 8: Security scan API');
    const secResp = await page.evaluate(async () => {
      return fetch('/api/security-scan', { method: 'POST' }).then(r => r.json());
    });
    if (secResp.ok) ok(`scan returned ${secResp.findings?.length || 0} findings from ${secResp.serversConnected} servers`);
    else fail('security scan', secResp.error);

    // ═══ 9: Context budget API ═══
    console.log('\nTEST 9: Context budget API');
    const ctxResp = await page.evaluate(async () => {
      return fetch('/api/context-budget?scope=global').then(r => r.json());
    });
    if (ctxResp.ok) ok(`context budget: ${ctxResp.percentUsed || 0}% used`);
    else fail('context budget', ctxResp.error);

    // ═══ 10: Security panel opens ═══
    console.log('\nTEST 10: Security panel UI');
    await page.click('#securityScanBtn');
    await page.waitForTimeout(500);
    const secPanel = page.locator('#securityPanel');
    if (await secPanel.isVisible()) ok('security panel opens');
    else fail('security panel', 'not visible');

    // ═══ 11: Context budget panel opens ═══
    console.log('\nTEST 11: Context budget UI');
    await page.locator('#securityClose').click();
    await page.waitForTimeout(300);
    const ctxBtn = page.locator('button:has-text("Context Budget")');
    if (await ctxBtn.isVisible()) {
      await ctxBtn.click();
      await page.waitForTimeout(500);
      const ctxPanel = page.locator('#ctxBudgetPanel');
      if (await ctxPanel.isVisible()) ok('context budget panel opens');
      else fail('context budget panel', 'not visible');
    } else {
      fail('fixture', 'context budget button not on this scope');
    }

    // ═══ 12: Click item shows detail ═══
    console.log('\nTEST 12: Item detail panel');
    await page.locator('#ctxBudgetClose').click();
    await page.locator('.s-cat[data-scope-id="global"][data-cat="skill"]').click();
    const firstItem = page.locator('.item[data-category=skill]').first();
    if (await firstItem.isVisible()) {
      await firstItem.click();
      await page.waitForTimeout(500);
      const detail = page.locator('#detailPanel');
      if (await detail.isVisible()) ok('detail panel opens on item click');
      else fail('detail panel', 'not visible after click');
    } else {
      fail('fixture', 'no items visible');
    }

    // ═══ 13: No JS errors ═══
    console.log('\nTEST 13: No JavaScript errors');
    if (errors.length === 0) ok('zero JS errors');
    else fail(`${errors.length} JS errors`, errors.join('; '));


    console.log(`\n═══ RESULTS: ${passed} passed, ${failed} failed ═══`);
    if (failed > 0) process.exitCode = 1;
  } catch (e) {
    console.error('❌ FATAL:', e.message);
    process.exitCode = 1;
  } finally {
    await page.waitForTimeout(250);
    await browser.close();
  }
}

async function smoke() {
  const [cli, old] = process.argv.slice(2);
  if (!cli) throw new Error('Pass the installed bin/cli.mjs path');
  const home = await mkdtemp(join(tmpdir(), 'cco-smoke-'));
  try {
    const root = join(home, '.claude');
    await mkdir(root);
    const skill = join(root, 'skills', 'cco', 'SKILL.md');
    const repo = join(home, 'fixture-repo');
    await mkdir(join(repo, '.claude'), { recursive: true });
    await mkdir(join(root, 'projects', repo.replace(/[^a-zA-Z0-9]/g, '-'), 'memory'), { recursive: true });
    await writeFile(join(home, '.claude.json'), JSON.stringify({
      projects: { [repo]: { mcpServers: { sample: { command: 'node', args: ['--version'] } } } },
    }));
    await writeFile(join(root, '.mcp.json'), JSON.stringify({
      mcpServers: { fixture: { command: 'node', args: ['--version'] } },
    }));
    if (old) await withDashboard(old, home, async () => {
      if (!(await readFile(skill, 'utf8')).includes('organizer@latest')) throw Error('Unexpected old skill');
    });
    await withDashboard(cli, home, async url => {
      if (!(await readFile(skill, 'utf8')).includes('organizer@' + version + ' --no-open')) throw Error('Wrong launcher');
      await browserCheck(url, home);
    });
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}
smoke().catch(err => { console.error(err); process.exitCode = 1; });
