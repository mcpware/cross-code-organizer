#!/usr/bin/env node

/**
 * cli.mjs — Entry point for Cross-Code Organizer (CCO).
 * Usage:
 *   node bin/cli.mjs              → Start web dashboard (HTTP server)
 *   node bin/cli.mjs --mcp        → Start MCP server (stdio, for AI clients)
 *   node bin/cli.mjs --port 3847  → Start web dashboard on custom port
 *   node bin/cli.mjs --help       → Show CLI usage
 */

import { access, constants } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { isNewerVersion } from '../src/version.mjs';

import { installLauncher } from '../src/launcher.mjs';
import { createRequire } from 'node:module';

const { version: localVersion } = createRequire(import.meta.url)('../package.json');
const args = process.argv.slice(2);
const isMcpMode = args.includes('--mcp');
const distillIdx = args.indexOf('--distill');
const isDistillMode = distillIdx !== -1;

if (args.includes('--help') || args.includes('-h')) {
  console.log(`Cross-Code Organizer (CCO)

Usage:
  cco [--port <number>] [--no-open]
  cross-code-organizer [--port <number>] [--no-open]
  cross-code-organizer --distill <session.jsonl>
  cross-code-organizer --mcp

Options:
  --port <number>          Dashboard port (default: 3847)
  --no-open                Do not open a browser automatically
  --no-install-skill       Leave the Claude Code /cco launcher untouched
  --distill <session>      Create a resumable distilled Claude session
  --mcp                    Run the MCP server over stdio
  -v, --version            Print the installed version
  -h, --help               Show this help`);
  process.exit(0);
}

if (args.includes('--version') || args.includes('-v')) {
  console.log(localVersion);
  process.exit(0);
}

// Claude Code is optional: Codex, OpenCode, and DSH-only users must still be
// able to start the cross-harness dashboard.
const claudeDir = join(homedir(), '.claude');
let hasClaudeHome = false;
try {
  await access(claudeDir, constants.R_OK);
  hasClaudeHome = true;
} catch {}

if (!isMcpMode && !isDistillMode && hasClaudeHome && !args.includes('--no-install-skill')) {
  try {
    const action = await installLauncher(claudeDir, localVersion);
    if (action) console.log(`  ✓ ${action} /cco skill for Claude Code`);
  } catch (err) {
    console.warn(`Could not install /cco skill: ${err.message}`);
  }
}

// ── Update check (non-blocking) ──
async function checkForUpdate() {
  try {
    const resp = await fetch('https://registry.npmjs.org/@mcpware/cross-code-organizer/latest', { signal: AbortSignal.timeout(3000) });
    if (!resp.ok) return null;
    const data = await resp.json();
    const latestVersion = data.version;

    if (isNewerVersion(latestVersion, localVersion)) {
      return { local: localVersion, latest: latestVersion };
    }
  } catch { /* silent — don't block startup */ }
  return null;
}

if (isDistillMode) {
  // CLI distill mode: npx @mcpware/cross-code-organizer --distill <session.jsonl>
  const sessionPath = args[distillIdx + 1];
  if (!sessionPath || !sessionPath.endsWith('.jsonl')) {
    console.error('\n  Usage: npx @mcpware/cross-code-organizer --distill <session.jsonl>\n');
    process.exit(1);
  }
  const { resolve } = await import('node:path');
  const { distillSession } = await import('../src/session-distiller.mjs');
  const fmt = b => b < 1024 ? b + 'B' : b < 1048576 ? (b / 1024).toFixed(1) + 'K' : (b / 1048576).toFixed(1) + 'M';
  try {
    const r = await distillSession(resolve(sessionPath));
    const s = r.stats;
    console.log(`\n  Session Distiller — by @mcpware/cross-code-organizer`);
    console.log(`  ─────────────────────────────────────────────────────`);
    console.log(`  Backup:    ${r.backupPath} (${fmt(s.backupBytes)})`);
    console.log(`  Distilled: ${r.outputPath} (${fmt(s.outputBytes)}, ${s.reduction} reduction)`);
    if (s.indexEntries > 0) {
      console.log(`  Index:     ${s.indexPath} (${s.indexEntries} refs)`);
    }
    console.log(`  Lines:     ${s.inputLines} → ${s.keptLines}\n`);
  } catch (err) {
    console.error(`\n  Error: ${err.message}\n`);
    process.exit(1);
  }
} else if (isMcpMode) {
  // MCP server mode — AI clients connect via stdio
  await import('../src/mcp-server.mjs');
} else {
  // Web dashboard mode — human opens browser
  const { startServer } = await import('../src/server.mjs');
  const { execFileSync } = await import('node:child_process');

  const portIdx = args.indexOf('--port');
  const port = portIdx !== -1 ? parseInt(args[portIdx + 1], 10) : 3847;

  // Check for update in background (don't block server start)
  const updatePromise = checkForUpdate();

  const server = startServer(port);

  // Show update notice after server starts (CLI users)
  updatePromise.then(update => {
    if (update) {
      console.log(`\n  📦 New version available! You're not on the latest.`);
      console.log(`     Run: npx @mcpware/cross-code-organizer@${update.latest}`);
      console.log(`     Or:  npm update -g @mcpware/cross-code-organizer\n`);
    }
  });

  if (!args.includes('--no-open') && process.env.CCO_NO_OPEN !== '1') {
    server.once('listening', () => {
      const address = server.address();
      const actualPort = typeof address === 'object' && address ? address.port : port;
      const dashboardUrl = `http://localhost:${actualPort}`;
      try {
        if (process.platform === 'win32') {
          execFileSync('cmd.exe', ['/d', '/s', '/c', 'start', '', dashboardUrl], { stdio: 'ignore' });
        } else {
          const openCmd = process.platform === 'darwin' ? 'open' : 'xdg-open';
          execFileSync(openCmd, [dashboardUrl], { stdio: 'ignore' });
        }
      } catch {
        // Browser didn't open, user can navigate to the printed URL manually.
      }
    });
  }
}
