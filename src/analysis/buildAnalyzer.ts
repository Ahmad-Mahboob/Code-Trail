import type { StoredEvent } from '../storage/storedEvent';

export interface BuildAnalysis {
	buildAttempts: number; successfulBuilds: number; failedBuilds: number; executionAttempts: number;
	buildDurationsMs: number[]; timeBetweenBuildsMs: number[]; finalBuildSucceeded?: boolean;
}

export class BuildAnalyzer {
	analyze(events: readonly StoredEvent[]): BuildAnalysis {
		const sorted = [...events].sort((a, b) => a.sequenceNumber - b.sequenceNumber);
		const starts = new Map<string, number>();
		const durations: number[] = []; const intervals: number[] = [];
		let attempts = 0; let success = 0; let failed = 0; let executions = 0; let finalBuildSucceeded: boolean | undefined;
		let previousBuild: number | undefined;
		for (const event of sorted) {
			const key = String(event.metadata.operationId ?? 'default');
			if (event.eventType === 'BUILD_STARTED') {
				attempts += 1;
				const time = Date.parse(event.timestamp);
				if (previousBuild !== undefined && time >= previousBuild) {intervals.push(time - previousBuild);}
				previousBuild = time; starts.set(key, time);
			} else if (event.eventType === 'BUILD_FINISHED') {
				const ok = event.metadata.succeeded === true || event.metadata.result === 'success' || event.metadata.exitCode === 0;
				finalBuildSucceeded = ok;
				if (ok) {success += 1;} else {failed += 1;}
				const start = starts.get(key); const end = Date.parse(event.timestamp);
				if (start !== undefined && Number.isFinite(end) && end >= start) {durations.push(end - start);}
				starts.delete(key);
			} else if (event.eventType === 'RUN_STARTED') {executions += 1;}
		}
		return { buildAttempts: attempts, successfulBuilds: success, failedBuilds: failed, executionAttempts: executions, buildDurationsMs: durations, timeBetweenBuildsMs: intervals, finalBuildSucceeded };
	}
}
