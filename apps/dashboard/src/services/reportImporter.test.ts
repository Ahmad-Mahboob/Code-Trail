import { describe, expect, it } from 'vitest';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { importCodeTrailReport, MAX_REPORT_SIZE_BYTES } from './reportImporter';

const validReport = {
	schemaVersion: 1,
	reportId: 'report-1',
	generatedAt: '2026-11-28T10:00:00.000Z',
	session: {
		sessionId: 'session-1', assignmentId: 'CS101-A1', assignmentTitle: 'Loops', courseName: 'CS 101', workspaceId: 'workspace-hash',
		state: 'SUBMITTED', startedAt: '2026-11-28T09:00:00.000Z', submittedAt: '2026-11-28T10:00:00.000Z', aiPolicy: 'unspecified',
		recordingCoverage: { activeDurationMs: 3600000, pausedDurationMs: 0, interruptedDurationMs: 0, interruptionCount: 0 },
	},
	summary: {
		documentChangeCount: 1, insertionCharacters: 10, deletionCharacters: 0, saveCount: 1, snapshotCount: 1, buildAttempts: 1,
		successfulBuilds: 1, failedBuilds: 0, executionAttempts: 1, editingSessionCount: 1, distinctFilesModified: 1,
		buildDurationsMs: [400], timeBetweenBuildsMs: [], snapshotSizeChanges: [],
	},
	coverage: { status: 'COMPLETE', activeDurationMs: 3600000, pausedDurationMs: 0, interruptedDurationMs: 0,
		interruptionCount: 0, filesObserved: ['main.cpp'], filesWithSnapshots: ['main.cpp'], recordingGaps: [], missingEvidence: [] },
	files: [{ filePath: 'main.cpp', snapshotIds: ['snapshot-1'], changeCount: 1, observedSizeChanges: [] }],
	indicators: [],
	events: [{ eventId: 'event-1', sessionId: 'session-1', sequenceNumber: 1, eventType: 'DOCUMENT_CHANGED',
		timestamp: '2026-11-28T09:05:00.000Z', source: 'VSCODE_DOCUMENT_EVENT', filePath: 'main.cpp',
		metadata: { insertedCharacters: 10, deletedCharacters: 0 } }],
	snapshots: [{ snapshotId: 'snapshot-1', sessionId: 'session-1', filePath: 'main.cpp', timestamp: '2026-11-28T09:10:00.000Z',
		documentVersion: 2, contentHash: 'hash', contentLength: 13, content: 'int main() {}' }],
	limitations: ['This report describes observable activity.'],
};

describe('CodeTrail JSON report importer', () => {
	it('accepts a valid, versioned report', async () => {
		const file = makeFile(JSON.stringify(validReport));
		const report = await importCodeTrailReport(file);
		expect(report.session.assignmentTitle).toBe('Loops');
		expect(report.events).toHaveLength(1);
	});

	it('returns a useful message for malformed JSON', async () => {
		await expect(importCodeTrailReport(makeFile('{'))).rejects.toThrow(/not valid JSON/i);
	});

	it('reports the first invalid report field instead of failing during render', async () => {
		const invalid = { ...validReport, schemaVersion: 9 };
		await expect(importCodeTrailReport(makeFile(JSON.stringify(invalid)))).rejects.toThrow(/schemaVersion/i);
	});

	it('requires a JSON report file', async () => {
		const file = new File([JSON.stringify(validReport)], 'notes.txt', { type: 'text/plain' });
		await expect(importCodeTrailReport(file)).rejects.toThrow(/\.json/i);
	});

	it('rejects indicators that point to event IDs absent from the report', async () => {
		const invalid = { ...validReport, indicators: [{ indicatorId: 'indicator-1', code: 'LARGE_INSERTION_OBSERVED', severity: 'REVIEW',
			explanation: 'A large edit was observed.', evidenceEventIds: ['missing-event'], generatedAt: '2026-11-28T10:00:00.000Z', limitations: [] }] };
		await expect(importCodeTrailReport(makeFile(JSON.stringify(invalid)))).rejects.toThrow(/missing-event/);
	});

	it('rejects snapshot content with an inconsistent byte length', async () => {
		const invalid = structuredClone(validReport);
		invalid.snapshots[0].contentLength += 1;
		await expect(importCodeTrailReport(makeFile(JSON.stringify(invalid)))).rejects.toThrow(/UTF-8 byte length/i);
	});

	it('rejects reports that exceed the import size limit before parsing', async () => {
		const file = makeFile('{}');
		Object.defineProperty(file, 'size', { value: MAX_REPORT_SIZE_BYTES + 1 });
		await expect(importCodeTrailReport(file)).rejects.toThrow(/100 MB/i);
	});

	it('validates the three fabricated demo reports for the overview, insertion, and interruption scenarios', async () => {
		const fixtureDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../fixtures/sample-reports');
		const files = (await readdir(fixtureDirectory)).filter((name) => name.endsWith('.json'));
		expect(files).toHaveLength(3);
		const reports = await Promise.all(files.map(async (name) => {
			const content = await readFile(path.join(fixtureDirectory, name), 'utf8');
			return importCodeTrailReport(new File([content], name, { type: 'application/json' }));
		}));
		expect(reports.map((report) => report.coverage.status).sort()).toEqual(['COMPLETE', 'COMPLETE', 'INTERRUPTED']);
		expect(reports.find((report) => report.indicators.some((indicator) => indicator.code === 'LARGE_INSERTION_OBSERVED'))).toBeDefined();
		expect(reports.find((report) => report.coverage.recordingGaps.length === 1)?.indicators[0].evidenceEventIds).toEqual(['demo-interrupted-session-event-5']);
	});

});

function makeFile(content: string): File {
	return new File([content], 'sample-report.json', { type: 'application/json' });
}
