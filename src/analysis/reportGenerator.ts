import { randomUUID } from 'crypto';
import type { AssignmentSession } from '../session';
import type { DocumentSnapshot } from '../storage/snapshotStore';
import type { StoredEvent } from '../storage/storedEvent';
import type { CodeTrailReport } from '../report';
import { BuildAnalyzer } from './buildAnalyzer';
import { CoverageAnalyzer } from './coverageAnalyzer';
import { EventAggregator } from './eventAggregator';
import { InsertionAnalyzer } from './insertionAnalyzer';

export class ReportGenerator {
	constructor(private readonly now: () => Date = () => new Date(), private readonly createId: () => string = randomUUID) {}

	generate(session: AssignmentSession, workspaceId: string, events: readonly StoredEvent[], snapshots: readonly DocumentSnapshot[]): CodeTrailReport {
		const generatedAt = this.now().toISOString();
		const aggregate = new EventAggregator().aggregate(events, snapshots);
		const builds = new BuildAnalyzer().analyze(events);
		const coverage = new CoverageAnalyzer().analyze(session, events, aggregate, generatedAt);
		const indicators = [...new InsertionAnalyzer().analyze(events, generatedAt), ...coverage.indicators];
		return {
			schemaVersion: 1, reportId: this.createId(), generatedAt,
			session: { sessionId: session.sessionId, assignmentId: session.details.assignmentId, assignmentTitle: session.details.title,
				courseName: session.details.courseName, workspaceId, state: session.state.toUpperCase() as CodeTrailReport['session']['state'],
				startedAt: session.startedAt, submittedAt: session.submittedAt, studentIdentifier: session.details.studentIdentifier,
				aiPolicy: session.details.aiAssistancePolicy, recordingCoverage: { activeDurationMs: coverage.activeDurationMs,
					pausedDurationMs: coverage.pausedDurationMs, interruptedDurationMs: coverage.interruptedDurationMs, interruptionCount: coverage.interruptionCount } },
			summary: { documentChangeCount: aggregate.documentChangeCount, insertionCharacters: aggregate.insertionCharacters, deletionCharacters: aggregate.deletionCharacters,
				saveCount: aggregate.saveCount, snapshotCount: aggregate.snapshotCount, ...builds, editingSessionCount: aggregate.editingSessionCount,
				distinctFilesModified: aggregate.distinctFilesModified, averageEditIntervalMs: aggregate.averageEditIntervalMs,
				snapshotSizeChanges: aggregate.snapshotSizeChanges },
			coverage: { status: coverage.status, activeDurationMs: coverage.activeDurationMs, pausedDurationMs: coverage.pausedDurationMs,
				interruptedDurationMs: coverage.interruptedDurationMs, interruptionCount: coverage.interruptionCount, filesObserved: coverage.filesObserved,
				filesWithSnapshots: coverage.filesWithSnapshots, recordingGaps: coverage.recordingGaps, missingEvidence: coverage.missingEvidence },
			files: aggregate.files, indicators, events: [...events], snapshots: [...snapshots],
			limitations: ['CodeTrail records observable activity within the configured workspace. It does not establish the human or AI origin of source code and does not independently determine academic misconduct.',
				'Reports include recorded source snapshots and event metadata. Interpret observations in context; missing activity is not evidence of misconduct.'],
		};
	}
}
