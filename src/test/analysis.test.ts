import * as assert from 'assert';
import { BuildAnalyzer } from '../analysis/buildAnalyzer';
import { CoverageAnalyzer } from '../analysis/coverageAnalyzer';
import { EventAggregator } from '../analysis/eventAggregator';
import { InsertionAnalyzer } from '../analysis/insertionAnalyzer';
import { ReportGenerator } from '../analysis/reportGenerator';
import { SessionManager } from '../session';
import { isCodeTrailReport } from '../report';
import type { StoredEvent } from '../storage/storedEvent';

suite('Report analysis', () => {
	test('aggregates document events and detects substantial edits with evidence IDs', () => {
		const events = [
			event('edit-1', 1, 'DOCUMENT_CHANGED', { insertedCharacters: 240, deletedCharacters: 2, insertedLines: 9 }, '2026-01-01T00:00:00.000Z'),
			event('save-1', 2, 'DOCUMENT_SAVED', {}, '2026-01-01T00:01:00.000Z'),
			event('edit-2', 3, 'DOCUMENT_CHANGED', { insertedCharacters: 12, deletedCharacters: 0, insertedLines: 1 }, '2026-01-01T00:02:00.000Z'),
		];
		const aggregate = new EventAggregator().aggregate(events, []);
		assert.strictEqual(aggregate.documentChangeCount, 2);
		assert.strictEqual(aggregate.insertionCharacters, 252);
		assert.strictEqual(aggregate.saveCount, 1);
		const indicators = new InsertionAnalyzer().analyze(events, '2026-01-01T01:00:00.000Z');
		assert.strictEqual(indicators.length, 1);
		assert.deepStrictEqual(indicators[0].evidenceEventIds, ['edit-1']);
		assert.match(indicators[0].explanation, /not proof/i);
	});

	test('counts build outcomes and execution attempts from lifecycle events', () => {
		const events = [
			event('b1', 1, 'BUILD_STARTED', { operationId: '1' }, '2026-01-01T00:00:00.000Z'),
			event('b2', 2, 'BUILD_FINISHED', { operationId: '1', succeeded: true }, '2026-01-01T00:00:02.000Z'),
			event('b3', 3, 'BUILD_STARTED', { operationId: '2' }, '2026-01-01T00:01:00.000Z'),
			event('b4', 4, 'BUILD_FINISHED', { operationId: '2', succeeded: false }, '2026-01-01T00:01:03.000Z'),
			event('r1', 5, 'RUN_STARTED', {}, '2026-01-01T00:02:00.000Z'),
			event('r2', 6, 'RUN_FINISHED', { exitCode: 0 }, '2026-01-01T00:02:05.000Z'),
		];
		const result = new BuildAnalyzer().analyze(events);
		assert.strictEqual(result.buildAttempts, 2);
		assert.strictEqual(result.successfulBuilds, 1);
		assert.strictEqual(result.failedBuilds, 1);
		assert.deepStrictEqual(result.buildDurationsMs, [2000, 3000]);
		assert.strictEqual(result.executionAttempts, 1);
	});

	test('reports interruption coverage as visible context, not misconduct evidence', () => {
		const manager = new SessionManager(() => Date.parse('2026-01-01T01:00:00.000Z'));
		manager.start({ title: 'Test', assignmentId: 'A1', courseName: 'CS', aiAssistancePolicy: 'unspecified' });
		const gap = event('gap-1', 2, 'TRACKING_GAP', { startedAt: '2026-01-01T00:30:00.000Z', endedAt: '2026-01-01T00:31:00.000Z', durationMs: 60000 }, '2026-01-01T00:31:00.000Z');
		const session = manager.submit();
		const aggregate = new EventAggregator().aggregate([gap], []);
		const coverage = new CoverageAnalyzer().analyze(session, [gap], aggregate, '2026-01-01T01:00:00.000Z');
		assert.strictEqual(coverage.status, 'INTERRUPTED');
		assert.deepStrictEqual(coverage.indicators[0].evidenceEventIds, ['gap-1']);
		assert.match(coverage.indicators[0].explanation, /not evidence of misconduct/i);
	});

	test('generates a schema-valid, self-contained report', () => {
		const manager = new SessionManager(() => Date.parse('2026-01-01T00:00:00.000Z'));
		manager.start({ title: 'Test', assignmentId: 'A1', courseName: 'CS', aiAssistancePolicy: 'unspecified' });
		const session = manager.submit();
		const report = new ReportGenerator(() => new Date('2026-01-01T01:00:00.000Z'), () => 'report-1').generate(session, 'workspace-hash', [], []);
		assert.strictEqual(report.reportId, 'report-1');
		assert.strictEqual(report.summary.documentChangeCount, 0);
		assert.strictEqual(isCodeTrailReport(report), true);
		assert.ok(report.limitations.some((limitation) => limitation.includes('does not independently determine academic misconduct')));
	});
});

function event(eventId: string, sequenceNumber: number, eventType: string, metadata: Record<string, unknown>, timestamp: string): StoredEvent {
	return { eventId, sessionId: 'session-1', sequenceNumber, eventType, timestamp, source: 'test', filePath: 'main.cpp', metadata };
}
