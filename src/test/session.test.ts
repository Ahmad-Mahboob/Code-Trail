import * as assert from 'assert';
import {
	AssignmentDetails,
	InvalidSessionTransitionError,
	SessionManager,
} from '../session';

const assignment: AssignmentDetails = {
	title: 'Arrays exercise',
	assignmentId: 'CS101-A1',
	courseName: 'Introduction to Programming',
	aiAssistancePolicy: 'restricted',
};

suite('SessionManager', () => {
	test('starts, pauses, resumes, and submits while tracking active time', () => {
		let now = Date.parse('2026-01-01T10:00:00.000Z');
		const manager = new SessionManager(() => now);
		const started = manager.start(assignment);
		assert.strictEqual(started.state, 'active');
		assert.match(started.sessionId, /^[0-9a-f-]{36}$/i);

		now += 60_000;
		manager.pause();
		now += 120_000;
		assert.strictEqual(manager.activeDurationMs(), 60_000);
		manager.resume();
		now += 30_000;
		const submitted = manager.submit();

		assert.strictEqual(submitted.state, 'submitted');
		assert.strictEqual(submitted.totalPausedMs, 120_000);
		assert.strictEqual(manager.activeDurationMs(), 90_000);
		assert.deepStrictEqual(submitted.transitions.map(({ type }) => type), [
			'started', 'paused', 'resumed', 'submitted',
		]);
	});

	test('rejects invalid transitions and prevents starting over an unfinished session', () => {
		const manager = new SessionManager(() => Date.parse('2026-01-01T10:00:00.000Z'));
		assert.throws(() => manager.pause(), InvalidSessionTransitionError);
		manager.start(assignment);
		assert.throws(() => manager.start(assignment), InvalidSessionTransitionError);
		assert.throws(() => manager.resume(), InvalidSessionTransitionError);
		manager.submit();
		assert.throws(() => manager.submit(), InvalidSessionTransitionError);
	});

	test('submitting from paused state includes the final pause interval', () => {
		let now = Date.parse('2026-01-01T10:00:00.000Z');
		const manager = new SessionManager(() => now);
		manager.start(assignment);
		now += 10_000;
		manager.pause();
		now += 50_000;
		manager.submit();
		assert.strictEqual(manager.activeDurationMs(), 10_000);
		assert.strictEqual(manager.current?.totalPausedMs, 50_000);
	});

	test('records ordered metadata events only while recording is active', () => {
		const manager = new SessionManager(() => Date.parse('2026-01-01T10:00:00.000Z'));
		manager.start(assignment);
		const change = manager.recordActivity({
			type: 'documentChange',
			filePath: 'main.cpp',
			documentVersion: 2,
			reason: 'unknown',
			insertedCharacters: 3,
			deletedCharacters: 0,
			insertedLines: 0,
			deletedLines: 0,
			changeRanges: [],
		});
		manager.pause();
		const ignoredWhilePaused = manager.recordActivity({
			type: 'fileSave',
			filePath: 'main.cpp',
			documentVersion: 2,
		});
		manager.resume();
		const save = manager.recordActivity({
			type: 'fileSave',
			filePath: 'main.cpp',
			documentVersion: 2,
		});

		assert.ok(change);
		assert.strictEqual(ignoredWhilePaused, undefined);
		assert.ok(save);
		assert.notStrictEqual(change.id, save.id);
		assert.deepStrictEqual(manager.getActivityEvents().map((event) => event.sequence), [1, 2]);
		assert.strictEqual(manager.current?.activityEventCount, 2);
	});

	test('restores unfinished sessions as interrupted and records the uncovered gap on resume', () => {
		let now = Date.parse('2026-01-01T10:00:00.000Z');
		const original = new SessionManager(() => now);
		original.start(assignment);
		now += 1000;
		original.recordActivity({ type: 'fileSave', filePath: 'main.cpp', documentVersion: 1 });
		const savedSession = original.current;
		const savedEvents = original.getActivityEvents();
		assert.ok(savedSession);

		now += 10_000;
		const restored = new SessionManager(() => now);
		restored.restoreInterrupted(savedSession, savedEvents);
		assert.strictEqual(restored.current?.state, 'interrupted');
		assert.strictEqual(restored.activeDurationMs(), 1000);

		now += 20_000;
		restored.resumeInterrupted();
		assert.strictEqual(restored.current?.totalInterruptedMs, 30_000);
		assert.strictEqual(restored.activeDurationMs(), 1000);
		const gap = restored.getActivityEvents().find((event) => event.type === 'trackingGap');
		assert.ok(gap && gap.durationMs === 30_000);
	});
});
