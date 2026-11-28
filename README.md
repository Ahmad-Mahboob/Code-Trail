# CodeTrail

**From submitted code to demonstrated understanding.**

CodeTrail is a VS Code extension and companion instructor dashboard for reviewing the observable development process behind programming assignments. During an explicitly started assignment session, the extension records supported C/C++ document edits and saves, source snapshots, session state, and builds or runs initiated through CodeTrail. It exports a JSON report that an instructor can inspect locally in the browser. The report adds context to a final submission; it does not determine authorship or misconduct.

**Hackathon:** Capital Youth Expo — Hackathon (Innovation Sprint), Competition Code 04-HK  
**Track:** Education / EdTech  
**Live dashboard:** Not deployed yet.  
**Public repository:** Not published yet.

## The problem and approach

Introductory programming assessment often centers on the final source files. That view may not show when a learner tested, revised, or recovered from errors. CodeTrail provides a limited activity record alongside the final work so an instructor can ask better follow-up questions and review process evidence in context. AI assistance can be legitimate under a course policy; a final file or a large edit alone cannot establish how code was authored.

The student starts, pauses, resumes, or submits a session in VS Code. While recording is active, CodeTrail observes changes and saves in supported `.c`, `.cpp`, `.h`, and `.hpp` workspace files, creates deduplicated snapshots, and records builds/runs started by its own commands. On submission it analyzes the recorded events and writes a versioned report. The separate React dashboard validates an imported report before presenting its overview, timeline, indicators, and snapshot comparisons.

## What is implemented

- Assignment session start, pause, resume, submission, and interrupted-session recovery.
- Local event storage, serialized writes, JSONL recovery, and session metadata.
- Supported C/C++ edit/save event collection and source snapshots with SHA-256 content hashes and consecutive-content deduplication.
- CodeTrail-managed C++17 build and run commands, including exit status and duration events.
- Versioned report generation with coverage information and review indicators such as a large insertion observation.
- Browser dashboard with schema validation, report overview, event filters/timeline, evidence context, snapshot history, and line comparison.
- Optional private instructor notes and reviewed status saved in that browser's local storage.
- Three fabricated sample reports and a one-click **Try Sample Report** demo.

The system does not collect activity from external editors or builds/runs not started by CodeTrail. The React dashboard has no backend and does not upload reports.

## How it works

```mermaid
flowchart TD
  Student["Student"] --> Workspace["VS Code workspace"]
  Workspace --> Extension["CodeTrail extension"]
  Extension --> Events["Session and event collection"]
  Extension --> Snapshots["Snapshot manager"]
  Events --> Storage["Local extension storage"]
  Snapshots --> Storage
  Storage --> Analysis["Report analysis and generation"]
  Analysis --> Report["Exported CodeTrail JSON report"]
  Report --> Dashboard["React instructor dashboard"]
  Dashboard --> Instructor["Instructor review"]
```

In short: a student works in VS Code, CodeTrail records supported activity locally, the student exports a JSON report, and an instructor opens that report in the dashboard.

There is no server or shared database in this data flow. A report contains the source snapshot contents captured in that session, so treat exported reports as student work and share them only with authorized reviewers.

## Privacy, fairness, and interpretation

Recording is assignment-scoped and begins only after the student starts a session. The extension records VS Code document events for supported source files; it does not implement global physical keyboard logging or global clipboard monitoring. Session data is stored on the local machine in VS Code extension global storage. Exported reports embed source snapshots. The dashboard parses imported JSON in the browser and keeps review notes/status in browser `localStorage`; the app source contains no report upload or backend API flow.

Coverage can be incomplete or interrupted. Activity during a tracking gap is unavailable. Other editors and workflows outside CodeTrail are not observed. Large insertions and other indicators are observations for human review, not proof of AI use, copying, or authorship. Instructors must consider context and give students a fair opportunity to explain their work.

## Technology and disclosures

| Area               | Technologies confirmed in the project                             |
| ------------------ | ----------------------------------------------------------------- |
| Extension          | TypeScript, VS Code Extension API, Node.js tooling, esbuild       |
| Dashboard          | React, TypeScript, Vite, Tailwind CSS, Zod, `diff`                |
| Tests and quality  | Mocha, VS Code Test CLI/Electron, Vitest, TypeScript, ESLint      |
| Package management | npm; root and dashboard each have a committed `package-lock.json` |

Runtime libraries used by the dashboard are React, React DOM, Zod, and `diff`. Extension code bundles its TypeScript with esbuild and uses VS Code's extension API; it declares no separate application runtime package dependency. Development/build dependencies are listed in each `package.json` (including Vite, Tailwind's Vite plugin, TypeScript, ESLint, esbuild, Mocha, Vitest, and VS Code test tooling).

The app uses no external API, model, authentication provider, or backend service at runtime. OpenAI Codex was used as a development coding assistant for implementation, troubleshooting, release review, and documentation; it is not called by CodeTrail at runtime. No separate icon or UI component package is installed; interface icons are inline SVGs. The UI uses system/browser fonts. See the package manifests and lockfiles for exact transitive dependency versions.

## Repository layout

```text
apps/dashboard/                 React report analyzer (Vite)
  src/                          UI, importer, schema, and importer tests
fixtures/sample-reports/        Fabricated demonstration reports
fixtures/generate-sample-reports.mjs
src/                            VS Code extension
  analysis/                     Event aggregation and report analysis
  storage/                      Local event, snapshot, and metadata persistence
  test/                         Extension unit and Extension Host tests
docs/                           Architecture, deployment, tests, checklist
.vscode/                        Shared launch and task configuration
package.json                    Extension scripts and manifest
```

## Getting started

Prerequisites: Node.js and npm, Visual Studio Code compatible with the `engines.vscode` value in the root `package.json`, and a C++ compiler (default `g++`) if you want to use the controlled C++ build/run commands.

```powershell
git clone <YOUR_PUBLIC_REPOSITORY_URL>
cd codetrail
npm ci
npm run compile
```

Open the repository folder in VS Code and press **F5**. In the Extension Development Host window, open a separate assignment workspace and run **CodeTrail: Start Assignment** from the Command Palette. Follow the prompts, edit and save a supported source file, optionally use CodeTrail's C++ build/run commands, then submit and export a report. The full walkthrough and storage details are in [docs/TESTING.md](docs/TESTING.md).

Extension commands include Start Assignment, Pause Recording, Resume Recording, Submit Assignment, Recover Interrupted Session, Show Local Storage Location, Export Session Report, Build Current C++ File, and Run Last Build. Use `codetrail.cppCompiler` to select a compiler executable. Build output is placed in `.codetrail-build/` and is ignored by Git.

The root `npm run package` script creates the production extension bundle after type/lint checks; it does not create a `.vsix`. This repository does not currently include the VS Code Marketplace packaging tool or a team publisher ID, so marketplace/VSIX publishing is not configured.

## Instructor dashboard

From the repository root:

```powershell
npm ci --prefix apps/dashboard
npm run dashboard:dev
```

Or run dashboard commands from `apps/dashboard`:

```powershell
npm ci
npm run dev
npm run build
npm test
```

Use **Try Sample Report** to explore fabricated data, or **Import report** to select a CodeTrail `.json` export. The importer enforces schema version 1, validates required fields and evidence links, checks snapshot byte lengths, and rejects reports over 100 MB. Invalid files display an explanation rather than opening as a report.

## Build and test commands

| Command from repository root | Purpose                                                        |
| ---------------------------- | -------------------------------------------------------------- |
| `npm run compile`            | Extension type check, lint, and production bundle              |
| `npm run test:unit`          | Extension/session/storage/analysis/privacy unit tests          |
| `npm test`                   | VS Code Extension Host tests; test runner may download VS Code |
| `npm run dashboard:build`    | Dashboard TypeScript check and Vite production build           |
| `npm run dashboard:test`     | Dashboard report importer and fixture tests                    |

See [docs/TESTING.md](docs/TESTING.md) for the manual checks and known environment requirements. A passing local build is not a substitute for running the Extension Host scenario in VS Code.

## Vercel deployment

Deploy only `apps/dashboard`, not the VS Code extension. The app is a static Vite SPA with relative asset paths, no backend, no environment variables, and no browser-history router requiring a rewrite.

| Vercel setting        | Value            |
| --------------------- | ---------------- |
| Root Directory        | `apps/dashboard` |
| Framework Preset      | Vite             |
| Install Command       | `npm ci`         |
| Build Command         | `npm run build`  |
| Output Directory      | `dist`           |
| Environment Variables | None             |

The dashboard has not been deployed; no live URL is available yet. Follow [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) to connect a public GitHub repository and verify the generated deployment URL.

## Demo and submission

- **Live demo:** Not deployed yet.
- **Walkthrough video (maximum 2 minutes):** Not recorded yet.
- **Finale presentation (PDF or PPTX):** Not prepared/linked yet.
- **Team:** Names and responsibilities to be supplied by the team.

The competition brief provided for this release task gives a submission deadline of **November 28, 2026 at 11:59 PM** and a Grand Finale on **December 2, 2026** (five-minute presentation plus two-minute Q&A). Confirm these details against the team's official manual. The registered track remains unverified. Track screenshots and recording guidance are listed in [docs/SUBMISSION_CHECKLIST.md](docs/SUBMISSION_CHECKLIST.md).

## Limitations and next steps

CodeTrail is not an AI-authorship detector. Document history cannot prove authorship; large insertions may be explained by normal workflows. Recording coverage depends on the extension being active and the supported workflow being used. Only `.c`, `.cpp`, `.h`, and `.hpp` workspace files are recorded; controlled build/run support is for the current C++ file. Reports include source snapshot contents. The dashboard's notes live only in the current browser profile and are not included in the report or synchronized.

Possible future work (not implemented): student understanding checks or Code Defense, more languages, LMS integration, course-level analytics, institutional sign-in, and instructor collaboration.

## Submission links

- Public repository: **Not published — add URL after team review.**
- Live dashboard: **Not deployed — add URL after production verification.**
- Two-minute walkthrough: **Not recorded — add link after review.**
- Grand Finale slide deck: **Not prepared/linked — add PDF or PPTX reference.**

No open-source license has been added. The team should select and approve a license before adding one; no license is implied by this repository.
