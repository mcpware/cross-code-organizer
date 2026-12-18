# CCO v0.20.1 verification, 18 December 2026 UTC

The [GitHub source](https://github.com/mcpware/cross-code-organizer/tree/4a97b28780ee0dd069f0020d8522d398837711f5) is available. The [publish run](https://github.com/mcpware/cross-code-organizer/actions/runs/50206612573) stopped at npm with `ENEEDAUTH`. At verification time, npm latest and GitHub Releases still showed 0.19.3. The MCP Registry lookup for 0.20.1 returned HTTP 404. There is no verified npm provenance for the new version.

## What passed

- Linux, Node 22 locally and Node 24 on GitHub. The final build passed 167 local unit tests, 215 browser tests on GitHub and 13 clean package checks. The same 13 checks passed locally after starting the stock npm 0.19.3 launcher in a disposable home.
- The isolated dashboard returned inventory for all four harnesses, including a test Codex MCP entry. Stdio initialization exposed five tools. The source launch with `--no-install-skill` left the fixture's Claude skill directory untouched.
- Windows paths were tested as fixtures. Native Windows and macOS operation remain unverified here. The Python 3.11 research lock was resolved separately. No research model was run.

## Reproduce from a fresh checkout

Use a disposable workspace with Node 22 or 24, npm, Git and Chromium's system libraries. The previous package runs only in the upgrade check.

```sh
git clone --depth 1 --branch v0.20.1 https://github.com/mcpware/cross-code-organizer.git cco-check
cd cco-check
git rev-parse HEAD
npm ci --ignore-scripts
CCO_RELEASE_TAG=v0.20.1 node scripts/verify-release.mjs
npm run test:unit
npm audit --omit=dev
npx playwright install chromium
npm test
work=$(mktemp -d)
archive=$(npm pack --silent --pack-destination "$work")
npm install --ignore-scripts --prefix "$work/new" "$work/$archive"
npm install --ignore-scripts --prefix "$work/old" @mcpware/cross-code-organizer@0.19.3
cli=node_modules/@mcpware/cross-code-organizer/bin/cli.mjs
node "$work/new/$cli" --help
node "$work/new/$cli" --version
node tests/pw-published-smoke.cjs "$work/new/$cli"
node tests/pw-published-smoke.cjs "$work/new/$cli" "$work/old/$cli"
```

These checks cover a locally packed build. After npm authorization is restored, verify the registry package, provenance, fresh install, MCP entry and GitHub Release separately.
