import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const outputDirectory = path.join(path.dirname(fileURLToPath(import.meta.url)), 'sample-reports');
const origin = Date.parse('2026-10-15T09:00:00.000Z');
const stamp = (minute, second = 0) => new Date(origin + minute * 60_000 + second * 1000).toISOString();
const hash = (content) => createHash('sha256').update(content, 'utf8').digest('hex');

function createEvent(sessionId, sequenceNumber, type, minute, filePath, metadata = {}, second = 0) {
	const source = type === 'DOCUMENT_CHANGED' ? 'VSCODE_DOCUMENT_EVENT'
		: type === 'DOCUMENT_SAVED' ? 'VSCODE_SAVE_EVENT'
			: type === 'SNAPSHOT_CREATED' ? 'CODETRAIL_SNAPSHOT'
				: type === 'TRACKING_GAP' ? 'CODETRAIL_RECOVERY' : 'CODETRAIL_COMMAND';
	return { eventId: `${sessionId}-event-${sequenceNumber}`, sessionId, sequenceNumber, eventType: type, timestamp: stamp(minute, second), source, filePath, metadata };
}

function createSnapshot(sessionId, snapshotId, filePath, version, minute, content) {
	return { snapshotId, sessionId, filePath, timestamp: stamp(minute), documentVersion: version,
		contentHash: hash(content), contentLength: Buffer.byteLength(content, 'utf8'), content };
}

function createReport({ sessionId, reportId, title, studentId, startMinute, endMinute, events, snapshots, indicators = [] }) {
	const changes = events.filter((event) => event.eventType === 'DOCUMENT_CHANGED');
	const saves = events.filter((event) => event.eventType === 'DOCUMENT_SAVED');
	const buildStarts = events.filter((event) => event.eventType === 'BUILD_STARTED');
	const buildFinishes = events.filter((event) => event.eventType === 'BUILD_FINISHED');
	const runStarts = events.filter((event) => event.eventType === 'RUN_STARTED');
	const snapshotEvents = events.filter((event) => event.eventType === 'SNAPSHOT_CREATED');
	const gaps = events.filter((event) => event.eventType === 'TRACKING_GAP');
	const files = [...new Set(events.flatMap((event) => event.filePath ? [event.filePath] : []))].map((filePath) => {
		const fileSnapshots = snapshots.filter((snapshot) => snapshot.filePath === filePath);
		const sizeChanges = [];
		for (let index = 1; index < fileSnapshots.length; index += 1) sizeChanges.push(fileSnapshots[index].contentLength - fileSnapshots[index - 1].contentLength);
		return { filePath, snapshotIds: fileSnapshots.map((snapshot) => snapshot.snapshotId),
			changeCount: changes.filter((event) => event.filePath === filePath).length, observedSizeChanges: sizeChanges };
	});
	const buildTimes = buildStarts.map((event) => Date.parse(event.timestamp));
	const buildDurationsMs = buildFinishes.map((event) => event.metadata.durationMs).filter((value) => typeof value === 'number');
	const interruptedDurationMs = gaps.reduce((sum, event) => sum + (typeof event.metadata.durationMs === 'number' ? event.metadata.durationMs : 0), 0);
	const totalDurationMs = (endMinute - startMinute) * 60_000;
	const activeDurationMs = Math.max(0, totalDurationMs - interruptedDurationMs);
	const docTimes = changes.map((event) => Date.parse(event.timestamp));
	const docIntervals = docTimes.slice(1).map((time, index) => time - docTimes[index]);
	const sizeChanges = [];
	for (const file of files) {
		const fileSnaps = snapshots.filter((snapshot) => snapshot.filePath === file.filePath);
		for (let index = 1; index < fileSnaps.length; index += 1) {
			const previousLength = fileSnaps[index - 1].contentLength;
			const currentLength = fileSnaps[index].contentLength;
			sizeChanges.push({ filePath: file.filePath, previousLength, currentLength, delta: currentLength - previousLength });
		}
	}
	return {
		schemaVersion: 1,
		reportId,
		generatedAt: stamp(endMinute),
		session: {
			sessionId, assignmentId: 'CS101-DEMO', assignmentTitle: title, courseName: 'Introduction to Programming · Demo',
			workspaceId: 'fabricated-demo-workspace', state: 'SUBMITTED', startedAt: stamp(startMinute), submittedAt: stamp(endMinute),
			studentIdentifier: studentId, aiPolicy: 'unspecified',
			recordingCoverage: { activeDurationMs, pausedDurationMs: 0, interruptedDurationMs, interruptionCount: gaps.length },
		},
		summary: {
			documentChangeCount: changes.length,
			insertionCharacters: changes.reduce((sum, event) => sum + number(event, 'insertedCharacters'), 0),
			deletionCharacters: changes.reduce((sum, event) => sum + number(event, 'deletedCharacters'), 0),
			saveCount: saves.length, snapshotCount: snapshotEvents.length, buildAttempts: buildStarts.length,
			successfulBuilds: buildFinishes.filter((event) => event.metadata.succeeded === true).length,
			failedBuilds: buildFinishes.filter((event) => event.metadata.succeeded !== true).length,
			executionAttempts: runStarts.length, editingSessionCount: 1, distinctFilesModified: new Set(changes.map((event) => event.filePath)).size,
			averageEditIntervalMs: docIntervals.length ? docIntervals.reduce((sum, interval) => sum + interval, 0) / docIntervals.length : undefined,
			buildDurationsMs, timeBetweenBuildsMs: buildTimes.slice(1).map((time, index) => time - buildTimes[index]),
			finalBuildSucceeded: buildFinishes.at(-1)?.metadata.succeeded, snapshotSizeChanges: sizeChanges,
		},
		coverage: {
			status: gaps.length ? 'INTERRUPTED' : files.length ? 'COMPLETE' : 'UNKNOWN', activeDurationMs, pausedDurationMs: 0,
			interruptedDurationMs, interruptionCount: gaps.length, filesObserved: files.map((file) => file.filePath),
			filesWithSnapshots: files.filter((file) => file.snapshotIds.length).map((file) => file.filePath),
			recordingGaps: gaps.map((event) => ({ eventId: event.eventId, startedAt: event.metadata.startedAt, endedAt: event.metadata.endedAt, durationMs: event.metadata.durationMs })),
			missingEvidence: [],
		},
		files, indicators, events, snapshots,
		limitations: [
			'CodeTrail records observable activity within the configured workspace. It does not establish the human or AI origin of source code and does not independently determine academic misconduct.',
			'This report is fabricated demonstration data and is not a real student submission.',
		],
	};
}

function number(event, key) { return typeof event.metadata[key] === 'number' ? event.metadata[key] : 0; }
function addEvent(events, sessionId, type, minute, filePath, metadata = {}, second = 0) {
	const event = createEvent(sessionId, events.length + 1, type, minute, filePath, metadata, second);
	events.push(event);
	return event;
}

function gradualDevelopment() {
	const sessionId = 'demo-gradual-session';
	const events = [];
	addEvent(events, sessionId, 'SESSION_STARTED', 0);
	addEvent(events, sessionId, 'DOCUMENT_CHANGED', 3, 'main.cpp', { insertedCharacters: 45, deletedCharacters: 0, insertedLines: 3, deletedLines: 0, documentVersion: 2, reason: 'unknown', changeRanges: [] });
	addEvent(events, sessionId, 'DOCUMENT_SAVED', 7, 'main.cpp', { documentVersion: 2 });
	const contentOne = '#include <iostream>\nint main() {\n    std::cout << "Hello";\n}\n';
	const snapshotOne = createSnapshot(sessionId, 'demo-gradual-snapshot-1', 'main.cpp', 2, 7, contentOne);
	addEvent(events, sessionId, 'SNAPSHOT_CREATED', 7, 'main.cpp', { documentVersion: 2, snapshotId: snapshotOne.snapshotId, contentHash: snapshotOne.contentHash, contentLength: snapshotOne.contentLength });
	addEvent(events, sessionId, 'DOCUMENT_CHANGED', 17, 'main.cpp', { insertedCharacters: 51, deletedCharacters: 0, insertedLines: 2, deletedLines: 0, documentVersion: 4, reason: 'unknown', changeRanges: [] });
	addEvent(events, sessionId, 'BUILD_STARTED', 22, 'main.cpp', { operationId: 'demo-build-1' });
	addEvent(events, sessionId, 'BUILD_FINISHED', 22, 'main.cpp', { operationId: 'demo-build-1', succeeded: true, exitCode: 0, durationMs: 820 }, 1);
	addEvent(events, sessionId, 'RUN_STARTED', 24, 'main.cpp', { operationId: 'demo-run-1' });
	addEvent(events, sessionId, 'RUN_FINISHED', 24, 'main.cpp', { operationId: 'demo-run-1', succeeded: true, exitCode: 0, durationMs: 900 }, 1);
	addEvent(events, sessionId, 'DOCUMENT_SAVED', 26, 'main.cpp', { documentVersion: 4 });
	const contentTwo = '#include <iostream>\nint main() {\n    const int count = 3;\n    std::cout << "Hello " << count;\n    return 0;\n}\n';
	const snapshotTwo = createSnapshot(sessionId, 'demo-gradual-snapshot-2', 'main.cpp', 4, 26, contentTwo);
	addEvent(events, sessionId, 'SNAPSHOT_CREATED', 26, 'main.cpp', { documentVersion: 4, snapshotId: snapshotTwo.snapshotId, contentHash: snapshotTwo.contentHash, contentLength: snapshotTwo.contentLength });
	addEvent(events, sessionId, 'SESSION_SUBMITTED', 30);
	return createReport({ sessionId, reportId: 'demo-report-gradual', title: 'Gradual development example', studentId: 'DEMO-001', startMinute: 0, endMinute: 30, events, snapshots: [snapshotOne, snapshotTwo] });
}

function largeInsertion() {
	const sessionId = 'demo-insertion-session';
	const events = [];
	addEvent(events, sessionId, 'SESSION_STARTED', 0);
	addEvent(events, sessionId, 'DOCUMENT_CHANGED', 2, 'main.cpp', { insertedCharacters: 38, deletedCharacters: 0, insertedLines: 3, deletedLines: 0, documentVersion: 2, reason: 'unknown', changeRanges: [] });
	const contentOne = '#include <iostream>\nint main() {\n    return 0;\n}\n';
	const snapshotOne = createSnapshot(sessionId, 'demo-insertion-snapshot-1', 'main.cpp', 2, 4, contentOne);
	addEvent(events, sessionId, 'SNAPSHOT_CREATED', 4, 'main.cpp', { documentVersion: 2, snapshotId: snapshotOne.snapshotId, contentHash: snapshotOne.contentHash, contentLength: snapshotOne.contentLength });
	const largeEdit = addEvent(events, sessionId, 'DOCUMENT_CHANGED', 11, 'main.cpp', { insertedCharacters: 438, deletedCharacters: 4, insertedLines: 14, deletedLines: 1, documentVersion: 4, reason: 'unknown', changeRanges: [] });
	const contentTwo = '#include <iostream>\n#include <vector>\nint main() {\n    std::vector<int> values{1, 2, 3, 4, 5};\n    for (const auto value : values) { std::cout << value << "\\n"; }\n    return 0;\n}\n';
	const snapshotTwo = createSnapshot(sessionId, 'demo-insertion-snapshot-2', 'main.cpp', 4, 12, contentTwo);
	addEvent(events, sessionId, 'SNAPSHOT_CREATED', 12, 'main.cpp', { documentVersion: 4, snapshotId: snapshotTwo.snapshotId, contentHash: snapshotTwo.contentHash, contentLength: snapshotTwo.contentLength });
	addEvent(events, sessionId, 'BUILD_STARTED', 14, 'main.cpp', { operationId: 'demo-build-fail' });
	addEvent(events, sessionId, 'BUILD_FINISHED', 14, 'main.cpp', { operationId: 'demo-build-fail', succeeded: false, exitCode: 1, durationMs: 460 }, 1);
	addEvent(events, sessionId, 'BUILD_STARTED', 18, 'main.cpp', { operationId: 'demo-build-pass' });
	addEvent(events, sessionId, 'BUILD_FINISHED', 18, 'main.cpp', { operationId: 'demo-build-pass', succeeded: true, exitCode: 0, durationMs: 610 }, 1);
	addEvent(events, sessionId, 'SESSION_SUBMITTED', 22);
	const indicator = { indicatorId: 'demo-large-insertion', code: 'LARGE_INSERTION_OBSERVED', severity: 'REVIEW',
	explanation: 'A substantial insertion was observed (438 characters, 14 lines). The source and origin of the text are unknown; this observation is not proof of copying or misconduct.',
	evidenceEventIds: [largeEdit.eventId], generatedAt: stamp(22), filePath: 'main.cpp', relevantTime: largeEdit.timestamp,
	limitations: ['Edit size alone cannot identify where text came from or who authored it.'], metadata: { insertedCharacters: 438, insertedLines: 14 } };
	return createReport({ sessionId, reportId: 'demo-report-large-insertion', title: 'Large insertion example', studentId: 'DEMO-002', startMinute: 0, endMinute: 22, events, snapshots: [snapshotOne, snapshotTwo], indicators: [indicator] });
}

function interruptedSession() {
	const sessionId = 'demo-interrupted-session';
	const events = [];
	addEvent(events, sessionId, 'SESSION_STARTED', 0);
	addEvent(events, sessionId, 'DOCUMENT_CHANGED', 4, 'main.cpp', { insertedCharacters: 32, deletedCharacters: 0, insertedLines: 2, deletedLines: 0, documentVersion: 1, reason: 'unknown', changeRanges: [] });
	const contentOne = 'int main() {\n    return 0;\n}\n';
	const snapshotOne = createSnapshot(sessionId, 'demo-interrupted-snapshot-1', 'main.cpp', 1, 5, contentOne);
	addEvent(events, sessionId, 'SNAPSHOT_CREATED', 5, 'main.cpp', { documentVersion: 1, snapshotId: snapshotOne.snapshotId, contentHash: snapshotOne.contentHash, contentLength: snapshotOne.contentLength });
	addEvent(events, sessionId, 'SESSION_INTERRUPTED', 10);
	const gap = addEvent(events, sessionId, 'TRACKING_GAP', 22, undefined, { startedAt: stamp(10), endedAt: stamp(22), durationMs: 720_000 });
	addEvent(events, sessionId, 'SESSION_RESUMED', 22);
	addEvent(events, sessionId, 'DOCUMENT_CHANGED', 24, 'main.cpp', { insertedCharacters: 50, deletedCharacters: 0, insertedLines: 2, deletedLines: 0, documentVersion: 4, reason: 'unknown', changeRanges: [] });
	const contentTwo = '#include <iostream>\nint main() {\n    std::cout << "Recovered";\n    return 0;\n}\n';
	const snapshotTwo = createSnapshot(sessionId, 'demo-interrupted-snapshot-2', 'main.cpp', 4, 24, contentTwo);
	addEvent(events, sessionId, 'SNAPSHOT_CREATED', 24, 'main.cpp', { documentVersion: 4, snapshotId: snapshotTwo.snapshotId, contentHash: snapshotTwo.contentHash, contentLength: snapshotTwo.contentLength });
	addEvent(events, sessionId, 'SESSION_SUBMITTED', 28);
	const indicator = { indicatorId: 'demo-tracking-gap', code: 'TRACKING_GAP_RECORDED', severity: 'INFO',
	explanation: `A recording interruption from ${stamp(10)} to ${stamp(22)} (720000 ms) is visible in the coverage record. Activity during that interval was not observed; this is not evidence of misconduct.`,
	evidenceEventIds: [gap.eventId], generatedAt: stamp(28), relevantTime: stamp(10), limitations: ['Activity during a tracking gap is unavailable to CodeTrail.'], metadata: { durationMs: 720_000 } };
	return createReport({ sessionId, reportId: 'demo-report-interrupted', title: 'Interrupted session example', studentId: 'DEMO-003', startMinute: 0, endMinute: 28, events, snapshots: [snapshotOne, snapshotTwo], indicators: [indicator] });
}

await mkdir(outputDirectory, { recursive: true });
for (const report of [gradualDevelopment(), largeInsertion(), interruptedSession()]) {
	await writeFile(path.join(outputDirectory, `${report.reportId}.json`), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
}
console.log('Generated three fabricated CodeTrail reports for dashboard testing.');
