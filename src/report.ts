import type { StoredEvent } from './storage/storedEvent';
import type { DocumentSnapshot } from './storage/snapshotStore';

export type CoverageStatus = 'COMPLETE' | 'INCOMPLETE' | 'INTERRUPTED' | 'UNKNOWN';
export type IndicatorSeverity = 'INFO' | 'REVIEW';

export interface ReviewIndicator {
	indicatorId: string;
	code: string;
	severity: IndicatorSeverity;
	explanation: string;
	evidenceEventIds: string[];
	generatedAt: string;
	filePath?: string;
	relevantTime?: string;
	limitations: string[];
	metadata?: Record<string, number | string | undefined>;
}

export interface ReportFile {
	filePath: string;
	snapshotIds: string[];
	changeCount: number;
	observedSizeChanges: number[];
}

export interface RecordingGap {
	eventId: string;
	startedAt: string;
	endedAt: string;
	durationMs: number;
}

export interface CodeTrailReport {
	schemaVersion: 1;
	reportId: string;
	generatedAt: string;
	session: {
		sessionId: string;
		assignmentId: string;
		assignmentTitle: string;
		courseName: string;
		workspaceId: string;
		state: 'ACTIVE' | 'PAUSED' | 'INTERRUPTED' | 'SUBMITTED';
		startedAt: string;
		submittedAt?: string;
		studentIdentifier?: string;
		aiPolicy: string;
		recordingCoverage: {
			activeDurationMs: number;
			pausedDurationMs: number;
			interruptedDurationMs: number;
			interruptionCount: number;
		};
	};
	summary: {
		documentChangeCount: number;
		insertionCharacters: number;
		deletionCharacters: number;
		saveCount: number;
		snapshotCount: number;
		buildAttempts: number;
		successfulBuilds: number;
		failedBuilds: number;
		executionAttempts: number;
		editingSessionCount: number;
		distinctFilesModified: number;
		averageEditIntervalMs?: number;
		buildDurationsMs: number[];
		timeBetweenBuildsMs: number[];
		finalBuildSucceeded?: boolean;
		snapshotSizeChanges: Array<{ filePath: string; previousLength: number; currentLength: number; delta: number }>;
	};
	coverage: {
		status: CoverageStatus;
		activeDurationMs: number;
		pausedDurationMs: number;
		interruptedDurationMs: number;
		interruptionCount: number;
		filesObserved: string[];
		filesWithSnapshots: string[];
		filesSubmitted?: string[];
		recordingGaps: RecordingGap[];
		missingEvidence: string[];
	};
	files: ReportFile[];
	indicators: ReviewIndicator[];
	events: StoredEvent[];
	snapshots: DocumentSnapshot[];
	limitations: string[];
}

export function isCodeTrailReport(value: unknown): value is CodeTrailReport {
	if (typeof value !== 'object' || value === null) {return false;}
	const report = value as Partial<CodeTrailReport>;
	return report.schemaVersion === 1
		&& typeof report.reportId === 'string'
		&& typeof report.generatedAt === 'string'
		&& typeof report.session === 'object'
		&& report.session !== null
		&& typeof report.summary === 'object'
		&& report.summary !== null
		&& typeof report.coverage === 'object'
		&& report.coverage !== null
		&& Array.isArray(report.files)
		&& Array.isArray(report.indicators)
		&& Array.isArray(report.events)
		&& Array.isArray(report.snapshots)
		&& Array.isArray(report.limitations);
}
