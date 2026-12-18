import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isNewerVersion } from './version.mjs';

// Exact generated templates from the published CLI and the unreleased candidate.
// An edited skill belongs to the user, even if it still contains @latest.
const legacy = new Set([
  '08b4983ca28456a2aeb4048efb1381424a084d7d10ce0e71ff3d43f35e514a5d',
  '5e8a4decc3131c9370742a8c41bfa937b028df6481dae85e20c6d8c6aa21f2da',
]);

export function launcher(version) {
  return `---
name: cco
description: Open the local Cross-Code Organizer dashboard to inspect and clean AI coding harness configuration
model: haiku
---

1. Run \`npx @mcpware/cross-code-organizer@${version} --no-open\` in the background.
2. Wait until CCO prints its local dashboard URL.
3. Open that exact URL with the available browser command or browser tool.
4. Tell the user the exact URL that CCO printed.

CCO inventories Claude Code, Codex CLI, OpenCode, and DeepSeek Harness configuration. Use it to inspect and edit supported memories, skills, agents, commands, hooks, instructions, MCP servers, and config, or to run preview-first Harness Doctor repairs.
`;
}

export async function installLauncher(claudeDir, version) {
  const dir = join(claudeDir, 'skills', 'cco');
  const file = join(dir, 'SKILL.md');
  const content = launcher(version);
  await mkdir(dir, { recursive: true });
  try {
    await writeFile(file, content, { flag: 'wx' });
    return 'Installed';
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
  }
  const info = await lstat(file);
  if (!info.isFile()) return;
  const previous = await readFile(file, 'utf8');
  const pinned = previous.match(/cross-code-organizer@(\d+\.\d+\.\d+) /)?.[1];
  const upgradable = pinned && previous === launcher(pinned) && isNewerVersion(version, pinned);
  if (!upgradable && !legacy.has(createHash('sha256').update(previous).digest('hex'))) return;

  const tmp = join(dir, '.cco-' + randomUUID());
  await writeFile(tmp, content, { flag: 'wx', mode: info.mode & 0o777 });
  try {
    if ((await lstat(file)).isFile() && await readFile(file, 'utf8') === previous) {
      await rename(tmp, file);
      return 'Updated';
    }
  } finally {
    await unlink(tmp).catch(err => { if (err.code !== 'ENOENT') throw err; });
  }
}
