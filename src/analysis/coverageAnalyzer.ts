import type { AssignmentSession } from '../session';
import type { StoredEvent } from '../storage/storedEvent';
import type { RecordingGap, ReviewIndicator } from '../report';
import type { EventAggregate } from './eventAggregator';

export interface CoverageAnalysis {
	status: 'COMPLETE' | 'INCOMPLETE' | 'INTERRUPTED' | 'UNKNOWN'; activeDurationMs: number; pausedDurationMs: number;
	interruptedDurationMs: number; interruptionCount: number; filesObserved: string[]; filesWithSnapshots: string[];
	recordingGaps: RecordingGap[]; missingEvidence: string[]; indicators: ReviewIndicator[];
}

export class CoverageAnalyzer {
	analyze(session: AssignmentSession, events: readonly StoredEvent[], aggregate: EventAggregate, generatedAt: string): CoverageAnalysis {
		const recordingGaps = events.filter((event) => event.eventType === 'TRACKING_GAP'
			&& typeof event.metadata.startedAt === 'string' && typeof event.metadata.endedAt === 'string')
			.map((event) => ({ eventId: event.eventId, startedAt: String(event.metadata.startedAt), endedAt: String(event.metadata.endedAt),
				durationMs: typeof event.metadata.durationMs === 'number' ? event.metadata.durationMs : 0 }));
		const missingEvidence: string[] = [];
		if (aggregate.files.length === 0) {missingEvidence.push('No supported source files were observed, so file coverage cannot be determined.');}
		if (aggregate.files.length > 0 && aggregate.files.every((file) => file.snapshotIds.length === 0)) {missingEvidence.push('No source snapshots were recorded for observed files.');}
		if (session.state !== 'submitted') {missingEvidence.push('The session has not been submitted.');}
		const interrupted = recordingGaps.length > 0 || session.state === 'interrupted' || session.totalInterruptedMs > 0;
		const status = interrupted ? 'INTERRUPTED'
			: aggregate.files.length === 0 ? 'UNKNOWN'
				: missingEvidence.length > 0 ? 'INCOMPLETE'
					: session.state === 'submitted' ? 'COMPLETE' : 'INCOMPLETE';
		const indicators: ReviewIndicator[] = recordingGaps.map((gap) => ({
			indicatorId: `tracking-gap-${gap.eventId}`, code: 'TRACKING_GAP_RECORDED', severity: 'INFO',
			explanation: `A recording interruption from ${gap.startedAt} to ${gap.endedAt} (${gap.durationMs} ms) is visible in the coverage record. Activity during that interval was not observed; this is not evidence of misconduct.`,
			evidenceEventIds: [gap.eventId], generatedAt, relevantTime: gap.startedAt,
			limitations: ['Activity during a tracking gap is unavailable to CodeTrail.'], metadata: { durationMs: gap.durationMs },
		}));
		return { status, activeDurationMs: Math.max(0, Date.parse(session.submittedAt ?? new Date().toISOString()) - Date.parse(session.startedAt) - session.totalPausedMs - session.totalInterruptedMs),
			pausedDurationMs: session.totalPausedMs, interruptedDurationMs: session.totalInterruptedMs, interruptionCount: recordingGaps.length,
			filesObserved: aggregate.files.map((file) => file.filePath), filesWithSnapshots: aggregate.files.filter((file) => file.snapshotIds.length).map((file) => file.filePath),
			recordingGaps, missingEvidence, indicators };
	}
}
