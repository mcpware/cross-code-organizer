# CCO v0.20.1 verification, 18 December 2026 UTC

The [npm package](https://www.npmjs.com/package/@mcpware/cross-code-organizer/v/0.20.1) reports the same commit as [v0.20.1](https://github.com/mcpware/cross-code-organizer/tree/4a97b28780ee0dd069f0020d8522d398837711f5). [npm publication](https://github.com/mcpware/cross-code-organizer/actions/runs/50206612573/attempts/2) succeeded after restoring trusted publishing. [Provenance](https://search.sigstore.dev/?logIndex=4456293905) is available. After npm propagation, the [recovery run](https://github.com/mcpware/cross-code-organizer/actions/runs/50211131144) registered the [MCP server](https://registry.modelcontextprotocol.io/v0.1/servers/io.github.mcpware%2Fcross-code-organizer/versions/0.20.1) and created the [GitHub Release](https://github.com/mcpware/cross-code-organizer/releases/tag/v0.20.1) without publishing to npm again.

## What passed

- Linux, Node 22 locally and Node 24 on GitHub. The final build passed 167 local unit tests, 215 browser tests on GitHub and 13 clean package checks. The same 13 checks passed locally after starting the stock npm 0.19.3 launcher in a disposable home.
- The isolated dashboard returned inventory for all four harnesses, including a test Codex MCP entry. Stdio initialization exposed five tools. The source launch with `--no-install-skill` left the fixture's Claude skill directory untouched.
- Windows paths were tested as fixtures. Native Windows and macOS operation remain unverified here. The Python 3.11 research lock was resolved separately. No research model was run.
- A fresh install from npm and an upgrade from npm 0.19.3 each passed 13 browser checks, including the paths reported in issues #11 and #12. The installed dependency tree passed `npm audit signatures`.
- The registry launch command returned server version 0.20.1 and five MCP tools. The original tag omits `--mcp` in `server.json`. Use the [corrected manifest](https://github.com/mcpware/cross-code-organizer/blob/a548d35/server.json) or pass the switch explicitly.

## First visit

If you open Backup Center before the version check finishes, release notes can appear behind it. Close Backup Center, dismiss the notes and reopen Backup Center. This sequence passed with a delayed response and a disposable home. The 215 dashboard tests use a returning visitor. The package smoke checks use a fresh browser.

## Reproduce from a fresh checkout

Use the updated test harness to dismiss the first-visit release dialog. It appears once the installed version matches npm latest.

Use a disposable workspace with Node 22 or 24, npm, Git and Chromium's system libraries. The previous package runs only in the upgrade check.

```sh
git clone https://github.com/mcpware/cross-code-organizer.git cco-check
cd cco-check
git checkout --detach e87ffa6
git diff --exit-code v0.20.1 HEAD -- bin src package.json package-lock.json
npm ci --ignore-scripts
CCO_RELEASE_TAG=v0.20.1 node scripts/verify-release.mjs
npm run test:unit
npm audit --omit=dev
npx playwright install chromium
npm test
work=$(mktemp -d)
npm install --ignore-scripts --prefix "$work/new" @mcpware/cross-code-organizer@0.20.1
(cd "$work/new" && npm audit signatures)
npm install --ignore-scripts --prefix "$work/old" @mcpware/cross-code-organizer@0.19.3
cli=node_modules/@mcpware/cross-code-organizer/bin/cli.mjs
node "$work/new/$cli" --help
node "$work/new/$cli" --version
node tests/pw-published-smoke.cjs "$work/new/$cli"
node tests/pw-published-smoke.cjs "$work/new/$cli" "$work/old/$cli"
```
