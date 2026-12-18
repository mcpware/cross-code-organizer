import assert from 'node:assert/strict';
import { link, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { installLauncher, launcher } from '../../src/launcher.mjs';

async function fixture(t) {
  const home = await mkdtemp(join(tmpdir(), 'cco-launcher-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const dir = join(home, 'skills', 'cco');
  await mkdir(dir, { recursive: true });
  return { home, file: join(dir, 'SKILL.md') };
}

test('match the unmodified published 0.19.3 launcher and migrate once', async t => {
  const { home, file } = await fixture(t);
  await writeFile(file, '---\nname: cco\ndescription: Open Cross-Code Organizer (CCO) dashboard to manage memories, skills, MCP servers across scopes\nmodel: haiku\n---\n\n1. Run `npx @mcpware/cross-code-organizer@latest` in background\n2. Wait 3 seconds for the server to start\n3. Open the browser: `xdg-open http://localhost:3847` (Linux) or `open http://localhost:3847` (macOS)\n4. Always tell the user: **http://localhost:3847**\n\nThe dashboard shows your full scope hierarchy (Global > Workspace > Project) with drag-and-drop between scopes.\n');
  assert.equal(await installLauncher(home, '0.20.1'), 'Updated');
  assert.equal(await readFile(file, 'utf8'), launcher('0.20.1'));
  assert.equal(await installLauncher(home, '0.20.1'), undefined);
  assert.equal(await installLauncher(home, '0.20.2'), 'Updated');
  assert.equal(await installLauncher(home, '0.20.1'), undefined);
  assert.equal(await readFile(file, 'utf8'), launcher('0.20.2'));
});

test('keep user edits even when they contain the old command', async t => {
  const { home, file } = await fixture(t);
  for (const version of ['latest', '0.20.1']) {
    const custom = launcher(version) + 'Use a separate browser.\n';
    await writeFile(file, custom);
    assert.equal(await installLauncher(home, '0.20.2'), undefined);
    assert.equal(await readFile(file, 'utf8'), custom);
  }
});

test('leave linked skills alone', { skip: process.platform === 'win32' }, async t => {
  const { home, file } = await fixture(t);
  const target = join(home, 'linked.md');
  await symlink(target, file);
  await installLauncher(home, '0.20.1');
  await assert.rejects(readFile(target), { code: 'ENOENT' });
  await writeFile(target, launcher('0.20.1'));
  await installLauncher(home, '0.20.2');
  assert.equal(await readFile(file, 'utf8'), launcher('0.20.1'));
});

test('leave hard-linked launchers in place', async t => {
  const { home, file } = await fixture(t);
  const shared = join(home, 'shared.md');
  await writeFile(shared, launcher('0.20.1'));
  await link(shared, file);
  assert.equal(await installLauncher(home, '0.20.2'), undefined);
  assert.equal(await readFile(file, 'utf8'), launcher('0.20.1'));
});
