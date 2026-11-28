# CodeTrail

**From submitted code to demonstrated understanding.**

CodeTrail pairs a VS Code extension with an instructor dashboard. During an explicitly started programming assignment session, the extension records supported C/C++ document activity, snapshots, and builds/runs launched through CodeTrail. Students can export a JSON report for an instructor to review alongside the final submission. The activity is contextual evidence; it is not proof of authorship or misconduct.

**Capital Youth Expo — Hackathon (Innovation Sprint), Competition 04-HK**

**Registered track:** Education

**Live instructor dashboard:** [dashboard-psi-six-80.vercel.app](https://dashboard-psi-six-80.vercel.app/)

**Public source repository:** [Ahmad-Mahboob/Code-Trail](https://github.com/Ahmad-Mahboob/Code-Trail)

## Project overview

CodeTrail is designed for introductory programming students, university programming instructors, computing departments, and educational institutions teaching programming fundamentals. Final-code-only assessment can make it difficult to understand how a learner approached, tested, and revised a solution. CodeTrail offers instructors a limited record of supported development activity to inform a conversation about the work.

AI assistance can be legitimate under a course policy. CodeTrail does not assume otherwise, and it does not determine whether code came from a person or an AI system.

## Problem statement

Generative AI can produce substantial portions of a programming assignment. If a student submits work they do not understand, reviewing only the final files can make it difficult for an instructor to assess the student's programming fundamentals or decide what follow-up discussion is needed. At the same time, AI-assisted learning can be allowed and beneficial. Instructors need context and conversation, not an unsupported automatic verdict based on a student's tool use.

## How it works

1. A student opens an assignment workspace in VS Code and explicitly starts a CodeTrail session.
2. While recording is active, the extension records edits and saves in supported `.c`, `.cpp`, `.h`, and `.hpp` files, and creates source snapshots.
3. CodeTrail build/run commands record their own C++ build and execution results.
4. On submission, CodeTrail analyzes available events, records coverage limitations, and generates a versioned JSON report.
5. The student exports the report. An instructor opens it in the browser dashboard to review the overview, timeline, indicators, and snapshots.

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

In short: activity is recorded locally in VS Code, exported by the student as JSON, and opened by the instructor in the dashboard. There is no backend or shared database.

## Implemented features

- Assignment session start, pause, resume, submit, and interrupted-session recovery.
- Assignment-scoped document edit/save events for supported C/C++ files, with insertion/deletion metadata.
- Initial, saved, changed-interval, and final source snapshots; SHA-256 hashing avoids consecutive duplicate snapshots.
- CodeTrail-managed C++17 build and run commands with duration and exit-status events.
- Report summary, coverage context, evidence-linked review indicators, and JSON export.
- Dashboard overview, chronological event timeline and filters, indicator evidence, snapshot navigation, and line comparison.
- Optional instructor notes and reviewed status stored in the current browser's local storage.
- A one-click **Try Sample Report** experience backed by fabricated data, plus three synthetic report fixtures for tests.

External editor activity and builds/runs not started through CodeTrail are outside the observed workflow. No LMS, authentication, instructor collaboration, student understanding quiz, or other planned roadmap items are currently implemented.

## Architecture

```text
Student workspace in VS Code
  -> CodeTrail extension (commands, session, document recorder, snapshots)
  -> VS Code extension global storage (events, session metadata, source snapshots)
  -> report analysis and JSON export
  -> user-selected report file
  -> React dashboard (browser-side validation and review)
  -> instructor
```

The dashboard is a separate static React/TypeScript application. It parses a user-selected report in the browser and validates schema version 1, required fields, event/snapshot references, evidence links, and snapshot byte lengths before showing the report. It enforces a 100 MB import limit. The app has no report-upload API, backend, or shared database. Dashboard notes/status are local to that browser and are not included in the report.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for component details.

## Privacy and fairness

- Recording begins only after the student starts an assignment session; pause and resume are explicit.
- The extension observes VS Code document events for supported files. It does not implement global physical keyboard logging or global clipboard monitoring.
- Session events and snapshots are stored on the local machine in VS Code extension global storage. CodeTrail does not encrypt them.
- Exported reports embed the captured source snapshots. Treat reports as student work and share them only with authorized reviewers.
- The dashboard processes the selected JSON in the browser. Review notes/status use browser `localStorage` and do not synchronize.
- Pauses, interruptions, unsupported file types, external editors, and external build/run workflows can leave gaps in the evidence.
- A large insertion or another indicator is an observation for human review. It does not prove AI use, copying, or authorship; instructors make decisions with context and a fair opportunity for student explanation.

## Technology and disclosures

### Application runtime libraries

| Application | Direct runtime dependencies |
|---|---|
| VS Code extension | VS Code Extension API and Node.js built-in modules (`crypto`, `fs`, `path`, `child_process`); no separate application runtime package dependency is declared |
| Instructor dashboard | `react`, `react-dom`, `zod`, `diff` |

### Development and build dependencies

| Manifest | Direct build/development dependencies |
|---|---|
| Root `package.json` | `esbuild`, `eslint`, `npm-run-all`, `typescript`, `typescript-eslint` |
| `apps/dashboard/package.json` | `@tailwindcss/vite`, `@vitejs/plugin-react`, `tailwindcss`, `typescript`, `vite` |

### Testing dependencies

| Manifest | Direct test dependencies |
|---|---|
| Root `package.json` | `@vscode/test-cli`, `@vscode/test-electron`; the extension unit script uses Mocha, resolved transitively through the VS Code test tooling |
| `apps/dashboard/package.json` | `vitest` |

### Type declarations

The root manifest directly includes `@types/mocha`, `@types/node`, and `@types/vscode`. The dashboard directly includes `@types/node`, `@types/react`, and `@types/react-dom`.

These categories distinguish application runtime from development-only tooling. Exact resolved versions and other transitive dependencies are recorded in the two npm lockfiles. The dashboard includes inline SVG icons and system/browser fonts; no separate icon or UI component package is installed.

### Platform APIs, external services, and AI tools

| Use | Disclosure |
|---|---|
| Extension platform | VS Code Extension API; Node.js built-in APIs for local file storage, hashing, and controlled processes |
| Dashboard platform | Browser File API for user-selected report files, `TextEncoder` for byte-length validation, and `localStorage` for local review notes |
| Hosting/source control | Vercel Hobby (free tier) serves the static dashboard at the supplied live URL; GitHub Free hosts the public source repository. Neither is an application runtime API dependency |
| Runtime APIs/models | No external API, LLM, authentication provider, backend, or report-upload API is used by the application source |
| OpenAI Codex (Free tier) | Free-plan included coding-agent access for coding, implementation, troubleshooting, and debugging; subject to free-plan usage limits |
| OpenAI ChatGPT (Free tier) | Free plan used for product planning, architecture/specification, and documentation; subject to free-plan usage limits |

All listed services and tools were used on their free tiers; no paid accounts, subscriptions, or API usage were used. The AI tools assisted development only; they are not runtime CodeTrail features. No OpenAI API key or paid OpenAI API calls were used for the listed development assistance. CodeTrail does not call OpenAI APIs at runtime.

## Getting started

Prerequisites: Node.js 20.19+ or 22.12+ for the dashboard toolchain, npm, and Visual Studio Code compatible with the root manifest's `engines.vscode` requirement. Install a C++ compiler such as `g++` if using the extension's build/run commands.

```powershell
git clone https://github.com/Ahmad-Mahboob/Code-Trail.git
cd Code-Trail
npm ci
npm run compile
```

Open the cloned folder in VS Code and press **F5** to launch the Extension Development Host. In that new window, open a separate assignment workspace, start a session, edit/save a supported file, and optionally use CodeTrail's build/run commands. Submit the session and use **CodeTrail: Export Session Report** to save its JSON report.

The root `npm run package` creates the production extension bundle after type/lint checks; it does not create a `.vsix`. VSIX/Marketplace packaging is not configured because this repository has no `@vscode/vsce` dependency or team publisher ID.

## Run the instructor dashboard

From the repository root:

```powershell
npm ci --prefix apps/dashboard
npm run dashboard:dev
```

Or from `apps/dashboard`:

```powershell
npm ci
npm run dev
npm run build
npm test
```

Choose **Try Sample Report** to explore fabricated data, or **Import report** to open a CodeTrail `.json` export. Review the submission overview, event timeline/filters, review indicators, and snapshots/comparison. Invalid or unsupported JSON reports display a validation error.

## Testing

| Command from the repository root | Purpose |
|---|---|
| `npm run compile` | Extension type check, lint, and esbuild bundle |
| `npm run test:unit` | Extension session, activity, storage/recovery, analysis, and privacy tests |
| `npm test` | VS Code Extension Host tests; may need to download a matching VS Code test instance |
| `npm run dashboard:build` | Dashboard TypeScript check and Vite production build |
| `npm run dashboard:test` | Dashboard importer/schema and synthetic fixture tests |

See [docs/TESTING.md](docs/TESTING.md) for manual extension, dashboard, and deployment scenarios. Test results from the latest release audit are recorded there when completed.

## Live demo

[Open the live CodeTrail instructor dashboard](https://dashboard-psi-six-80.vercel.app/). This is the React report analyzer, not the VS Code extension. Import a report or use **Try Sample Report**. The dashboard reads selected reports in the browser; there is no report upload service.

## Walkthrough video

[Watch the CodeTrail walkthrough](https://youtu.be/7ZNj8qBjfcI?si=uWenssSeqXvJv4O-).

## Screenshots

The following screenshots show the extension and instructor dashboard. Student-identifying text and the local workspace path have been redacted in the public copies.

| Active assignment session | CodeTrail build and run |
|---|---|
| ![CodeTrail active assignment session in VS Code](docs/assets/Active-Session.png) | ![C++ program running in the CodeTrail task terminal](docs/assets/Build-Run-Task-Result.png) |

| Dashboard report overview | Development timeline |
|---|---|
| ![CodeTrail instructor dashboard report overview](docs/assets/Dashboard-Report.png) | ![CodeTrail recorded development timeline](docs/assets/Development-timeline.png) |

| Snapshot comparison |
|---|
| ![CodeTrail source snapshot comparison](docs/assets/Snapshot-Comparison.png) |

## Limitations and roadmap

CodeTrail is not an AI-authorship detector. Document history cannot prove who wrote the code; large insertions can have legitimate explanations. Only supported VS Code C/C++ document events and CodeTrail-initiated build/run workflows are observed. Coverage can be incomplete or interrupted, and reports contain source snapshots. Human review and student context remain necessary.

Potential future work, **not implemented**: student understanding checks/Code Defense, support for additional languages, LMS integration, course-level analytics, institutional authentication, and instructor collaboration.

## Hackathon project links

- **GitHub repository:** https://github.com/Ahmad-Mahboob/Code-Trail
- **Live dashboard:** https://dashboard-psi-six-80.vercel.app/
- **Walkthrough video:** [Watch on YouTube](https://youtu.be/7ZNj8qBjfcI?si=uWenssSeqXvJv4O-)
- **Finale presentation deck:** [Download the PDF](docs/submission/CodeTrail-Hackathon-Pitch.pdf)

The supplied competition brief lists the build window as **November 16–28, 2026** and the Grand Finale as **December 2, 2026**.

No open-source license has been approved or included. Public competition submission does not by itself grant a license to reuse the source.
