import { z } from 'zod';

const timestamp = z.string().min(1).refine((value) => Number.isFinite(Date.parse(value)), 'Expected a valid date and time.');
const event = z.object({
	eventId: z.string().min(1), sessionId: z.string().min(1), sequenceNumber: z.number().int().positive(),
	eventType: z.string().min(1), timestamp, source: z.string().min(1), filePath: z.string().optional(),
	metadata: z.record(z.string(), z.unknown()),
});
const snapshot = z.object({
	snapshotId: z.string().min(1), sessionId: z.string().min(1), filePath: z.string().min(1), timestamp,
	documentVersion: z.number().int().nonnegative(), contentHash: z.string().min(1), contentLength: z.number().nonnegative(), content: z.string(),
});
const indicator = z.object({
	indicatorId: z.string().min(1), code: z.string().min(1), severity: z.enum(['INFO', 'REVIEW']),
	explanation: z.string().min(1), evidenceEventIds: z.array(z.string().min(1)).min(1), generatedAt: timestamp,
	filePath: z.string().optional(), relevantTime: timestamp.optional(), limitations: z.array(z.string()),
	metadata: z.record(z.string(), z.union([z.number(), z.string(), z.undefined()])).optional(),
});

export const codeTrailReportSchema = z.object({
	schemaVersion: z.literal(1), reportId: z.string().min(1), generatedAt: timestamp,
	session: z.object({
		sessionId: z.string().min(1), assignmentId: z.string(), assignmentTitle: z.string(), courseName: z.string(), workspaceId: z.string(),
		state: z.enum(['ACTIVE', 'PAUSED', 'INTERRUPTED', 'SUBMITTED']), startedAt: timestamp, submittedAt: timestamp.optional(),
		studentIdentifier: z.string().optional(), aiPolicy: z.string(),
		recordingCoverage: z.object({ activeDurationMs: z.number().nonnegative(), pausedDurationMs: z.number().nonnegative(),
			interruptedDurationMs: z.number().nonnegative(), interruptionCount: z.number().int().nonnegative() }),
	}),
	summary: z.object({
		documentChangeCount: z.number().nonnegative(), insertionCharacters: z.number().nonnegative(), deletionCharacters: z.number().nonnegative(),
		saveCount: z.number().nonnegative(), snapshotCount: z.number().nonnegative(), buildAttempts: z.number().nonnegative(),
		successfulBuilds: z.number().nonnegative(), failedBuilds: z.number().nonnegative(), executionAttempts: z.number().nonnegative(),
		editingSessionCount: z.number().nonnegative(), distinctFilesModified: z.number().nonnegative(), averageEditIntervalMs: z.number().optional(),
		buildDurationsMs: z.array(z.number()), timeBetweenBuildsMs: z.array(z.number()), finalBuildSucceeded: z.boolean().optional(),
		snapshotSizeChanges: z.array(z.object({ filePath: z.string(), previousLength: z.number(), currentLength: z.number(), delta: z.number() })),
	}),
	coverage: z.object({ status: z.enum(['COMPLETE', 'INCOMPLETE', 'INTERRUPTED', 'UNKNOWN']), activeDurationMs: z.number(),
		pausedDurationMs: z.number(), interruptedDurationMs: z.number(), interruptionCount: z.number(), filesObserved: z.array(z.string()),
		filesWithSnapshots: z.array(z.string()), filesSubmitted: z.array(z.string()).optional(),
		recordingGaps: z.array(z.object({ eventId: z.string(), startedAt: timestamp, endedAt: timestamp, durationMs: z.number() })),
		missingEvidence: z.array(z.string()),
	}),
	files: z.array(z.object({ filePath: z.string(), snapshotIds: z.array(z.string()), changeCount: z.number(), observedSizeChanges: z.array(z.number()) })),
	indicators: z.array(indicator), events: z.array(event), snapshots: z.array(snapshot), limitations: z.array(z.string()),
}).superRefine((report, context) => {
	const eventIds = new Set(report.events.map((item) => item.eventId));
	for (const [indicatorIndex, item] of report.indicators.entries()) {
		for (const evidenceId of item.evidenceEventIds) {
			if (!eventIds.has(evidenceId)) {
				context.addIssue({ code: 'custom', path: ['indicators', indicatorIndex, 'evidenceEventIds'], message: `Evidence event "${evidenceId}" is not included in this report.` });
			}
		}
	}
	for (const [eventIndex, item] of report.events.entries()) {
		if (item.sessionId !== report.session.sessionId) context.addIssue({ code: 'custom', path: ['events', eventIndex, 'sessionId'], message: 'Event belongs to a different session.' });
	}
	for (const [gapIndex, gap] of report.coverage.recordingGaps.entries()) {
		if (!eventIds.has(gap.eventId) || !report.events.some((item) => item.eventId === gap.eventId && item.eventType === 'TRACKING_GAP')) {
			context.addIssue({ code: 'custom', path: ['coverage', 'recordingGaps', gapIndex, 'eventId'], message: 'Recording gap does not reference a TRACKING_GAP event in this report.' });
		}
	}
	const snapshotsById = new Map(report.snapshots.map((item) => [item.snapshotId, item]));
	for (const [fileIndex, file] of report.files.entries()) {
		for (const snapshotId of file.snapshotIds) {
			const matching = snapshotsById.get(snapshotId);
			if (!matching || matching.filePath !== file.filePath) context.addIssue({ code: 'custom', path: ['files', fileIndex, 'snapshotIds'], message: `Snapshot "${snapshotId}" is missing or belongs to another file.` });
		}
	}
	for (const [snapshotIndex, item] of report.snapshots.entries()) {
		if (item.sessionId !== report.session.sessionId) context.addIssue({ code: 'custom', path: ['snapshots', snapshotIndex, 'sessionId'], message: 'Snapshot belongs to a different session.' });
		if (new TextEncoder().encode(item.content).length !== item.contentLength) context.addIssue({ code: 'custom', path: ['snapshots', snapshotIndex, 'contentLength'], message: 'Snapshot content length does not match its UTF-8 byte length.' });
	}
});

export type CodeTrailReport = z.infer<typeof codeTrailReportSchema>;
export type StoredEvent = CodeTrailReport['events'][number];
export type DocumentSnapshot = CodeTrailReport['snapshots'][number];
export type ReviewIndicator = CodeTrailReport['indicators'][number];
