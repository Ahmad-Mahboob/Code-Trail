# CodeTrail architecture

## Components and data flow

```mermaid
flowchart LR
  subgraph VSCode[Student workstation · VS Code]
    Commands[Assignment and C++ commands]
    Recorder[Document recorder]
    Session[Session model]
    Snapshots[Snapshot manager]
    Analysis[Event aggregation and analysis]
    Storage[(Extension global storage)]
    Commands --> Session
    Recorder --> Session
    Session --> Storage
    Recorder --> Snapshots
    Snapshots --> Storage
    Commands --> Analysis
    Storage --> Analysis
  end
  Analysis --> Report[Versioned JSON report]
  Report -->|user exports and imports file| Importer[Dashboard Zod importer]
  subgraph Browser[Instructor browser]
    Importer --> UI[React overview, timeline, indicators, snapshots]
    UI --> Notes[(Browser localStorage review notes)]
  end
```

No server, shared database, or external API is part of the current system. The report moves between extension and dashboard as a file selected by the user.

## Extension lifecycle

`src/extension.ts` initializes the extension, registers commands and document listeners, opens local storage, and handles recovery candidates. `src/session.ts` represents assignment state and active, paused, submitted, or interrupted time. `src/assignmentCommands.ts` drives the user prompts and state transitions. Closing VS Code during recording leaves a recoverable session; on a later activation, the extension asks the user to resume or finalize. A resumed session includes an explicit tracking-gap event for the unobserved interval.

The document recorder (`src/documentRecorder.ts`) listens to VS Code text-document change and save events while a session is recording. It accepts supported `.c`, `.cpp`, `.h`, and `.hpp` files within the workspace, applies the configured maximum tracked file size, normalizes workspace-relative paths, and records edit metadata such as inserted/deleted character counts. It is not a global keyboard or clipboard listener.

`src/snapshotManager.ts` captures supported document contents initially, following saves and changed intervals, and at submission. `src/storage/snapshotStore.ts` hashes content with SHA-256 and skips writing consecutive duplicate content. Snapshots retain full source content.

## Local persistence and recovery

`src/storage/localStorageManager.ts` stores per-session data under VS Code's extension `globalStorageUri`, not in the assignment workspace. Session metadata and snapshots are written atomically; `src/storage/jsonlEventStore.ts` appends events and can repair an incomplete trailing JSONL record during recovery. Persistence operations are serialized to preserve write order. Malformed metadata or snapshots are skipped/reported by recovery handling rather than treated as valid evidence.

Local storage is not encrypted by CodeTrail. File-system protections depend on the user's operating system/account. Exported reports are portable JSON and contain captured source snapshots; users should handle them as student submissions.

## Build and run events

`src/cppCommands.ts` exposes controlled commands for compiling the current `.cpp` file with the configured compiler (default `g++`) using C++17, and running the last successful build. The executable is written under `.codetrail-build/`. Only tasks started through these CodeTrail commands are observed; external terminals, IDEs, and builds are outside the evidence.

## Analysis and report

`src/analysis/` aggregates stored events and calculates build, coverage, and insertion observations. `src/report.ts` defines and validates schema version 1, while `src/analysis/reportGenerator.ts` combines the session, summary, coverage, files, indicators, events, snapshots, and limitations into `report.json`. Indicators link back to evidence event IDs. A large insertion is presented as an observation with limitations, never a finding about authorship.

The extension also keeps session event logs and snapshots beside report data in its local global-storage session directory. **CodeTrail: Export Session Report** lets the user select a submitted session and choose where to save a JSON report.

## Dashboard

`apps/dashboard` is a separate React + TypeScript application built by Vite. `src/services/reportImporter.ts` reads a selected `.json` file, limits its size to 100 MB, parses JSON, and validates the result against `src/types/report.ts` using Zod. Validation checks schema version, required values, event/session ownership, indicator evidence references, recording-gap references, snapshot references, and UTF-8 content lengths before rendering.

`src/App.tsx` presents the overview, event timeline/filter controls, review indicators/evidence, snapshots, and line-level snapshot comparison. Review notes and reviewed status use browser `localStorage`, scoped by report ID. They are browser-local state, not part of the imported report and not synchronized. A fabricated fixture is bundled for the **Try Sample Report** button; other synthetic cases remain available under `fixtures/sample-reports/` for test/import practice.

## Trust boundaries and constraints

- The extension records only its supported VS Code workflow; absence of an event does not establish absence of work.
- Tracking pauses, interruptions, unsupported extensions, external editors, and unobserved builds affect completeness.
- Snapshot and exported report content is source code; the project does not encrypt it.
- Dashboard report data stays in the browser implementation, but the site host necessarily serves the static application assets. No report upload endpoint exists in this repository.
- Review indicators support human inspection and cannot establish who authored code or whether AI was used.
