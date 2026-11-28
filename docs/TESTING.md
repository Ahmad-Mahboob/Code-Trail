# Testing CodeTrail

Run commands from the repository root unless a different directory is specified. Install root dependencies with `npm ci` and dashboard dependencies with `npm ci --prefix apps/dashboard`.

## Automated checks

| Command | What it checks |
|---|---|
| `npm run compile` | Extension TypeScript check, ESLint, esbuild bundle |
| `npm run test:unit` | Session, activity, storage/recovery, report analysis, and privacy unit tests |
| `npm test` | VS Code Extension Host test suite; pretest compiles/lints first and the test runner may download VS Code |
| `npm run dashboard:build` | Dashboard TypeScript check and production Vite build |
| `npm run dashboard:test` | Dashboard report importer, validation, and sample fixture tests |

Dashboard production output is `apps/dashboard/dist/`; extension bundle output is `dist/`. These are generated and ignored by Git.

The root `npm run package` command builds the production extension bundle, not a `.vsix`. The repository has no `@vscode/vsce` tool dependency or publisher ID configured, so installing a packaged VSIX is not part of the current verified workflow; use F5 for development testing.

## Extension manual scenario

1. Open the repository in VS Code and press **F5** to open Extension Development Host.
2. In the new window, open a separate folder as an assignment workspace.
3. Run **CodeTrail: Start Assignment**, enter the requested assignment metadata and recording choices, and confirm the recording notice.
4. Edit and save a `.c`, `.cpp`, `.h`, or `.hpp` workspace file. Confirm the event counter changes.
5. Pause recording, edit/save, resume, and confirm paused edits are not collected.
6. For a C++ workspace, run **CodeTrail: Build Current C++ File** and **CodeTrail: Run Last Build**. Confirm task output and build/run events; if needed set `codetrail.cppCompiler` to an installed compiler.
7. Submit the session, export its report, and inspect the JSON for summary, coverage, events, indicators, and snapshots.
8. Optional recovery check: interrupt a test session by closing the host, reopen it, recover/resume, and verify a tracking-gap record communicates the unavailable interval.

Use fabricated test source only. Reports include full captured snapshots.

## Dashboard manual scenario

1. Run `npm run dashboard:dev` at the root or `npm run dev` in `apps/dashboard`.
2. Select **Try Sample Report** and inspect overview metrics, timeline filters, indicator evidence, and snapshots/comparison.
3. Close the sample and import `fixtures/sample-reports/demo-report-interrupted.json`; verify coverage and interruption context.
4. Import a real local test export only when appropriate; confirm its event count and snapshot views match the export.
5. Select malformed JSON or a non-report JSON file; verify the UI explains why it was rejected.
6. Run `npm run dashboard:build` and `npm run dashboard:test` before deployment.

## Test limitations

The Extension Host suite may need network access to download a matching VS Code test installation. If the download is blocked, that is an environment limitation and the integration suite remains unverified; report it clearly rather than treating it as passed. The unit suite and compile command do not replace the manual F5 workflow. Vercel production checks must be performed after the team creates the project and gets an actual deployment URL.
