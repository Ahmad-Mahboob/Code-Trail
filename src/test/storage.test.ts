import * as assert from 'assert';
import { appendFile, mkdtemp, readFile, readdir, rm, writeFile } from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { SessionManager } from '../session';
import { ReportGenerator } from '../analysis/reportGenerator';
import { JsonlEventStore } from '../storage/jsonlEventStore';
import { LocalStorageManager } from '../storage/localStorageManager';
import { SnapshotStore } from '../storage/snapshotStore';
import { StoredEvent } from '../storage/storedEvent';

suite('Local storage', () => {
	test('serializes JSONL events, skips duplicate IDs, and repairs an incomplete final line', async () => {
		const root = await mkdtemp(path.join(os.tmpdir(), 'codetrail-jsonl-'));
		try {
			const filePath = path.join(root, 'events.jsonl');
			const warnings: string[] = [];
			const store = new JsonlEventStore(filePath, (warning) => warnings.push(warning));
			const first = sampleStoredEvent('event-1');
			const second = sampleStoredEvent('event-2');
			assert.strictEqual((await store.append(first))?.sequenceNumber, 1);
			assert.strictEqual((await store.append(second))?.sequenceNumber, 2);
			assert.strictEqual(await store.append(first), undefined);
			const completeLines = (await readFile(filePath, 'utf8')).trimEnd().split('\n');
			await writeFile(filePath, `${completeLines[0]}\nnot-json\n${completeLines[1]}\n`, 'utf8');
			await appendFile(filePath, '{"eventId":"interrupted"', 'utf8');

			const recovered = await new JsonlEventStore(filePath, (warning) => warnings.push(warning)).load();
			assert.deepStrictEqual(recovered.map(({ eventId }) => eventId), ['event-1', 'event-2']);
			assert.ok(warnings.some((warning) => warning.includes('incomplete final event')));
			assert.ok(warnings.some((warning) => warning.includes('corrupted event record')));
			assert.ok((await readFile(filePath, 'utf8')).endsWith('\n'));
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});

	test('stores snapshots by SHA-256 and skips identical content', async () => {
		const root = await mkdtemp(path.join(os.tmpdir(), 'codetrail-snapshot-'));
		try {
			const store = new SnapshotStore(path.join(root, 'snapshots'), 'session-1', () => undefined);
			const first = await store.create('main.cpp', 1, 'int main() {}');
			assert.ok(first);
			assert.match(first.contentHash, /^[0-9a-f]{64}$/);
			assert.strictEqual(await store.create('main.cpp', 1, 'int main() {}'), undefined);
			const second = await store.create('main.cpp', 2, 'int main() { return 0; }');
			assert.ok(second);
			assert.strictEqual((await store.readAll()).length, 2);

			const reopened = new SnapshotStore(path.join(root, 'snapshots'), 'session-1', () => undefined);
			assert.strictEqual(await reopened.create('main.cpp', 2, 'int main() { return 0; }'), undefined);

			const secondPath = path.join(root, 'snapshots', `${second.snapshotId}.json`);
			const tampered = JSON.parse(await readFile(secondPath, 'utf8')) as { content: string };
			tampered.content = 'unexpected edit';
			await writeFile(secondPath, JSON.stringify(tampered), 'utf8');
			const warnings: string[] = [];
			const corruptStore = new SnapshotStore(path.join(root, 'snapshots'), 'session-1', (warning) => warnings.push(warning));
			assert.strictEqual((await corruptStore.readAll()).length, 1);
			assert.ok(warnings.some((warning) => warning.includes('invalid snapshot')));
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});

	test('persists session transitions and recovers an unfinished session explicitly', async () => {
		const root = await mkdtemp(path.join(os.tmpdir(), 'codetrail-recovery-'));
		const workspaceKey = 'workspace-hash';
		const errors: Error[] = [];
		const warnings: string[] = [];
		try {
			const storage = new LocalStorageManager(root, workspaceKey, (error) => errors.push(error), (warning) => warnings.push(warning));
			await storage.initialize();
			const sessions = new SessionManager();
			const subscription = storage.attach(sessions);
			sessions.start({ title: 'Storage test', assignmentId: 'A1', courseName: 'CS101', aiAssistancePolicy: 'unspecified' });
			for (let version = 1; version <= 8; version += 1) {
				sessions.recordActivity({ type: 'fileSave', filePath: 'main.cpp', documentVersion: version });
			}
			await storage.flush();
			subscription.dispose();

			const reopenedStorage = new LocalStorageManager(root, workspaceKey, (error) => errors.push(error), (warning) => warnings.push(warning));
			await reopenedStorage.initialize();
			const unfinished = await reopenedStorage.loadUnfinishedSessions();
			assert.strictEqual(unfinished.length, 1);
			assert.strictEqual(unfinished[0].session.state, 'active');
			assert.strictEqual(unfinished[0].activityEvents.length, 8);

			const recoveredManager = new SessionManager();
			const recoverySubscription = reopenedStorage.attach(recoveredManager);
			recoveredManager.restoreInterrupted(unfinished[0].session, unfinished[0].activityEvents);
			assert.strictEqual(recoveredManager.current?.state, 'interrupted');
			recoveredManager.resumeInterrupted();
			recoveredManager.submit();
			await reopenedStorage.flush();
			recoverySubscription.dispose();
			assert.deepStrictEqual(errors, []);
			assert.deepStrictEqual(await reopenedStorage.loadUnfinishedSessions(), []);

			const sessionId = unfinished[0].session.sessionId;
			const sessionPath = path.join(root, 'sessions', sessionId);
			const records = (await readFile(path.join(sessionPath, 'events.jsonl'), 'utf8')).trim().split('\n').map((line) => JSON.parse(line) as StoredEvent);
			assert.deepStrictEqual(records.map(({ sequenceNumber }) => sequenceNumber), Array.from({ length: 13 }, (_, index) => index + 1));
			const snapshotFiles = await readdir(path.join(sessionPath, 'snapshots'));
			assert.deepStrictEqual(snapshotFiles, []);
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});

	test('persists completed reports and lists submitted sessions for export', async () => {
		const root = await mkdtemp(path.join(os.tmpdir(), 'codetrail-report-'));
		try {
			const storage = new LocalStorageManager(root, 'workspace-hash', () => undefined, () => undefined);
			await storage.initialize();
			const sessions = new SessionManager(() => Date.parse('2026-01-01T00:00:00.000Z'));
			const subscription = storage.attach(sessions);
			const started = sessions.start({ title: 'Report test', assignmentId: 'A1', courseName: 'CS', aiAssistancePolicy: 'unspecified' });
			const submitted = sessions.submit();
			await storage.flush();
			const report = new ReportGenerator(() => new Date('2026-01-01T01:00:00.000Z'), () => 'report-1')
				.generate(submitted, 'workspace-hash', await storage.loadEvents(started.sessionId), []);
			await storage.saveReport(report);
			await storage.flush();
			assert.strictEqual((await storage.loadReport(started.sessionId))?.reportId, 'report-1');
			assert.strictEqual((await storage.listSubmittedSessions()).length, 1);
			subscription.dispose();
		} finally { await rm(root, { recursive: true, force: true }); }
	});

	test('persists CodeTrail build and run task events with their session IDs', async () => {
		const root = await mkdtemp(path.join(os.tmpdir(), 'codetrail-build-events-'));
		try {
			const storage = new LocalStorageManager(root, 'workspace-hash', () => undefined, () => undefined);
			await storage.initialize();
			const sessions = new SessionManager();
			const subscription = storage.attach(sessions);
			const session = sessions.start({ title: 'Build event test', assignmentId: 'A1', courseName: 'CS', aiAssistancePolicy: 'unspecified' });
			sessions.recordActivity({ type: 'buildStarted', operationId: 'op-build', filePath: 'src/main.cpp' });
			sessions.recordActivity({ type: 'buildFinished', operationId: 'op-build', filePath: 'src/main.cpp', succeeded: true, exitCode: 0, durationMs: 1200 });
			sessions.recordActivity({ type: 'runStarted', operationId: 'op-run', filePath: 'src/main.cpp' });
			sessions.recordActivity({ type: 'runFinished', operationId: 'op-run', filePath: 'src/main.cpp', succeeded: true, exitCode: 0, durationMs: 800 });
			await storage.flush();
			const stored = await storage.loadEvents(session.sessionId);
			assert.deepStrictEqual(stored.slice(-4).map((event) => event.eventType), ['BUILD_STARTED', 'BUILD_FINISHED', 'RUN_STARTED', 'RUN_FINISHED']);
			assert.ok(stored.every((event) => event.sessionId === session.sessionId));
			subscription.dispose();
		} finally { await rm(root, { recursive: true, force: true }); }
	});

	test('startup scan skips completed sessions and still finds an unfinished session', async () => {
		const root = await mkdtemp(path.join(os.tmpdir(), 'codetrail-startup-scan-'));
		try {
			const storage = new LocalStorageManager(root, 'workspace-hash', () => undefined, () => undefined);
			await storage.initialize();
			const sessions = new SessionManager();
			const subscription = storage.attach(sessions);
			for (let index = 0; index < 12; index += 1) {
				sessions.start({ title: `Completed ${index}`, assignmentId: `A${index}`, courseName: 'CS', aiAssistancePolicy: 'unspecified' });
				sessions.submit();
			}
			const unfinished = sessions.start({ title: 'Still active', assignmentId: 'ACTIVE', courseName: 'CS', aiAssistancePolicy: 'unspecified' });
			await storage.flush();
			subscription.dispose();
			const reopened = new LocalStorageManager(root, 'workspace-hash', () => undefined, () => undefined);
			await reopened.initialize();
			const recovered = await reopened.loadUnfinishedSessions();
			assert.strictEqual(recovered.length, 1);
			assert.strictEqual(recovered[0].session.sessionId, unfinished.sessionId);
			assert.strictEqual(recovered[0].session.state, 'active');
		} finally { await rm(root, { recursive: true, force: true }); }
	});
});

function sampleStoredEvent(eventId: string): Omit<StoredEvent, 'sequenceNumber'> {
	return {
		eventId,
		sessionId: 'session-1',
		eventType: 'DOCUMENT_SAVED',
		timestamp: '2026-01-01T00:00:00.000Z',
		source: 'VSCODE_SAVE_EVENT',
		filePath: 'main.cpp',
		metadata: { documentVersion: 1 },
	};
}
