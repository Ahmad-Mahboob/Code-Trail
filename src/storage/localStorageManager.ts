import { mkdir, readFile, readdir } from 'fs/promises';
import * as path from 'path';
import type { AssignmentSession, SessionManager, SessionMutation } from '../session';
import type { ActivityEvent } from '../activity';
import { hydrateActivityEvent, isStoredEvent, storeActivityEvent, storeTransition } from './storedEvent';
import type { StoredEvent } from './storedEvent';
import { ensureDirectory, writeJsonAtomically } from './fileUtils';
import { JsonlEventStore } from './jsonlEventStore';
import { SnapshotStore } from './snapshotStore';
import type { DocumentSnapshot } from './snapshotStore';
import type { CodeTrailReport } from '../report';
import { isCodeTrailReport } from '../report';

interface SessionMetadata {
	storageSchemaVersion: 1;
	workspaceKey: string;
	updatedAt: string;
	session: AssignmentSession;
}

export interface RecoveredSession {
	session: AssignmentSession;
	activityEvents: ActivityEvent[];
}

const sessionIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class LocalStorageManager {
	private readonly sessionsPath: string;
	private readonly eventStores = new Map<string, JsonlEventStore>();
	private readonly snapshotStores = new Map<string, SnapshotStore>();
	private queue: Promise<void> = Promise.resolve();
	private lastError: Error | undefined;
	private errorWasReported = false;
	private detachSessionListener: (() => void) | undefined;

	constructor(
		readonly storagePath: string,
		readonly workspaceKey: string,
		private readonly onError: (error: Error) => void,
		private readonly onWarning: (warning: string) => void,
	) {
		this.sessionsPath = path.join(storagePath, 'sessions');
	}

	async initialize(): Promise<void> {
		await ensureDirectory(this.sessionsPath);
	}

	attach(sessions: SessionManager): { dispose(): void } {
		this.detachSessionListener?.();
		this.detachSessionListener = sessions.subscribe((mutation) => {
			void this.handleMutation(mutation).catch(() => undefined);
		});
		return { dispose: () => this.detachSessionListener?.() };
	}

	async createSnapshot(sessionId: string, filePath: string, documentVersion: number, content: string): Promise<DocumentSnapshot | undefined> {
		return this.enqueue(async () => {
			const store = this.getSnapshotStore(sessionId);
			return store.create(filePath, documentVersion, content);
		});
	}

	async loadSnapshots(sessionId: string): Promise<readonly DocumentSnapshot[]> {
		return this.enqueue(() => this.getSnapshotStore(sessionId).readAll());
	}

	async loadEvents(sessionId: string): Promise<readonly StoredEvent[]> {
		return this.enqueue(() => this.getEventStore(sessionId).load());
	}

	async saveReport(report: CodeTrailReport): Promise<void> {
		await this.enqueue(async () => writeJsonAtomically(path.join(this.getSessionPath(report.session.sessionId), 'report.json'), report));
	}

	async loadReport(sessionId: string): Promise<CodeTrailReport | undefined> {
		return this.enqueue(async () => {
			try {
				const value: unknown = JSON.parse(await readFile(path.join(this.getSessionPath(sessionId), 'report.json'), 'utf8'));
				if (!isCodeTrailReport(value) || value.session.sessionId !== sessionId) { this.onWarning(`Skipped invalid report for session ${sessionId}.`); return undefined; }
				return value;
			} catch (error) {
				if (isMissingFile(error)) {return undefined;}
				this.onWarning(`Could not read report for session ${sessionId}: ${errorMessage(error)}.`);
				return undefined;
			}
		});
	}

	async listSubmittedSessions(): Promise<AssignmentSession[]> {
		await this.flush();
		const entries = await readdir(this.sessionsPath, { withFileTypes: true });
		const sessions: AssignmentSession[] = [];
		for (const entry of entries) {
			if (!entry.isDirectory() || !sessionIdPattern.test(entry.name)) {continue;}
			try {
				const value: unknown = JSON.parse(await readFile(path.join(this.getSessionPath(entry.name), 'metadata.json'), 'utf8'));
				if (isSessionMetadata(value) && value.workspaceKey === this.workspaceKey && value.session.state === 'submitted') {sessions.push(value.session);}
			} catch (error) { if (!isMissingFile(error)) {this.onWarning(`Could not read session metadata in ${entry.name}: ${errorMessage(error)}.`);} }
		}
		return sessions.sort((a, b) => (b.submittedAt ?? '').localeCompare(a.submittedAt ?? ''));
	}

	async loadUnfinishedSessions(): Promise<RecoveredSession[]> {
		await this.flush();
		const directories = await readdir(this.sessionsPath, { withFileTypes: true });
		const sessionDirectories = directories.filter((entry) => entry.isDirectory() && sessionIdPattern.test(entry.name));
		const recovered = (await mapConcurrent(sessionDirectories, 16, async (entry) => {
			try {
				const parsed: unknown = JSON.parse(await readFile(path.join(this.getSessionPath(entry.name), 'metadata.json'), 'utf8'));
				if (!isSessionMetadata(parsed) || parsed.session.sessionId !== entry.name) {
					this.onWarning(`Skipped invalid session metadata in ${entry.name}.`);
					return undefined;
				}
				if (parsed.workspaceKey !== this.workspaceKey || parsed.session.state === 'submitted') {return undefined;}
				return parsed;
			} catch (error) {
				this.onWarning(`Could not read session metadata in ${entry.name}: ${errorMessage(error)}.`);
				return undefined;
			}
		})).filter((metadata): metadata is SessionMetadata => metadata !== undefined)
			.sort((left, right) => left.updatedAt.localeCompare(right.updatedAt));

		const recoveredSessions = await mapConcurrent<SessionMetadata, RecoveredSession | undefined>(recovered, 8, async (metadata) => {
			const sessionId = metadata.session.sessionId;
			const events = await this.getEventStore(sessionId).load();
			const activityEvents = events.flatMap((event) => {
				const activity = hydrateActivityEvent(event);
				return activity ? [activity] : [];
			});
			const inferredState = inferSessionState(events, metadata.session.state);
			if (inferredState === 'submitted') {return undefined;}
			const session = {
				...metadata.session,
				state: inferredState,
				transitions: hydrateTransitions(metadata.session.transitions, events),
				activityEventCount: activityEvents.length,
			};
			await this.getSnapshotStore(sessionId).initialize();
			return { session, activityEvents };
		});
		const sessions = recoveredSessions.filter((session): session is RecoveredSession => session !== undefined);
		if (sessions.length > 1) {
			this.onWarning('Multiple unfinished CodeTrail sessions exist for this workspace. Recovering the most recently updated session; older sessions remain pending.');
			return sessions.slice(-1);
		}
		return sessions;
	}

	async flush(): Promise<void> {
		await this.queue;
		if (this.lastError) {throw this.lastError;}
	}

	private handleMutation(mutation: SessionMutation): Promise<void> {
		return this.enqueue(async () => {
			const session = mutation.session;
			const sessionPath = this.getSessionPath(session.sessionId);
			await ensureDirectory(path.join(sessionPath, 'snapshots'));
			const eventStore = this.getEventStore(session.sessionId);
			if (mutation.kind === 'transition') {
				if (mutation.transition.type !== 'started') {await eventStore.append(storeTransition(mutation.transition, session.sessionId, 0));}
				await this.writeMetadata(sessionPath, session);
				if (mutation.transition.type === 'started') {await eventStore.append(storeTransition(mutation.transition, session.sessionId, 0));}
				return;
			}
			await eventStore.append(storeActivityEvent(mutation.event, 0));
		});
	}

	private async writeMetadata(sessionPath: string, session: AssignmentSession): Promise<void> {
		const metadata: SessionMetadata = {
			storageSchemaVersion: 1,
			workspaceKey: this.workspaceKey,
			updatedAt: new Date().toISOString(),
			session,
		};
		await writeJsonAtomically(path.join(sessionPath, 'metadata.json'), metadata);
	}

	private getEventStore(sessionId: string): JsonlEventStore {
		this.validateSessionId(sessionId);
		let store = this.eventStores.get(sessionId);
		if (!store) {
			store = new JsonlEventStore(path.join(this.getSessionPath(sessionId), 'events.jsonl'), this.onWarning, sessionId);
			this.eventStores.set(sessionId, store);
		}
		return store;
	}

	private getSnapshotStore(sessionId: string): SnapshotStore {
		this.validateSessionId(sessionId);
		let store = this.snapshotStores.get(sessionId);
		if (!store) {
			store = new SnapshotStore(path.join(this.getSessionPath(sessionId), 'snapshots'), sessionId, this.onWarning);
			this.snapshotStores.set(sessionId, store);
		}
		return store;
	}

	private getSessionPath(sessionId: string): string {
		this.validateSessionId(sessionId);
		return path.join(this.sessionsPath, sessionId);
	}

	private validateSessionId(sessionId: string): void {
		if (!sessionIdPattern.test(sessionId)) {throw new Error('Invalid CodeTrail session ID.');}
	}

	private enqueue<T>(operation: () => Promise<T>): Promise<T> {
		const result = this.queue.then(operation);
		this.queue = result.then(() => undefined, (error: unknown) => {
			const normalizedError = error instanceof Error ? error : new Error(String(error));
			this.lastError = normalizedError;
			if (!this.errorWasReported) {
				this.errorWasReported = true;
				this.onError(normalizedError);
			}
		});
		return result;
	}
}

function inferSessionState(events: readonly StoredEvent[], fallback: AssignmentSession['state']): AssignmentSession['state'] {
	const transition = [...events].reverse().find((event) => event.eventType.startsWith('SESSION_'));
	if (!transition) {return fallback;}
	switch (transition.eventType) {
		case 'SESSION_STARTED':
		case 'SESSION_RESUMED': return 'active';
		case 'SESSION_PAUSED': return 'paused';
		case 'SESSION_INTERRUPTED': return 'interrupted';
		case 'SESSION_SUBMITTED': return 'submitted';
		default: return fallback;
	}
}

async function mapConcurrent<T, R>(items: readonly T[], concurrency: number, mapper: (item: T) => Promise<R>): Promise<R[]> {
	const results = new Array<R>(items.length);
	let nextIndex = 0;
	const workerCount = Math.min(items.length, Math.max(1, Math.floor(concurrency)));
	await Promise.all(Array.from({ length: workerCount }, async () => {
		while (true) {
			const index = nextIndex;
			nextIndex += 1;
			if (index >= items.length) {return;}
			results[index] = await mapper(items[index]);
		}
	}));
	return results;
}

function hydrateTransitions(
	metadataTransitions: AssignmentSession['transitions'],
	events: readonly StoredEvent[],
): AssignmentSession['transitions'] {
	const transitions = new Map(metadataTransitions.map((transition) => [transition.id, transition]));
	for (const event of events) {
		if (!event.eventType.startsWith('SESSION_')) {continue;}
		const type = event.eventType.slice('SESSION_'.length).toLowerCase();
		if (type === 'started' || type === 'paused' || type === 'resumed' || type === 'interrupted' || type === 'submitted') {
			transitions.set(event.eventId, { id: event.eventId, type, timestamp: event.timestamp });
		}
	}
	return [...transitions.values()].sort((left, right) => left.timestamp.localeCompare(right.timestamp));
}

function isSessionMetadata(value: unknown): value is SessionMetadata {
	if (typeof value !== 'object' || value === null) {return false;}
	const metadata = value as Partial<SessionMetadata>;
	if (metadata.storageSchemaVersion !== 1 || typeof metadata.workspaceKey !== 'string' || typeof metadata.updatedAt !== 'string') {return false;}
	if (typeof metadata.session !== 'object' || metadata.session === null) {return false;}
	const session = metadata.session as Partial<AssignmentSession>;
	return typeof session.sessionId === 'string'
		&& isAssignmentDetails(session.details)
		&& (session.state === 'active' || session.state === 'paused' || session.state === 'interrupted' || session.state === 'submitted')
		&& typeof session.startedAt === 'string'
		&& Number.isFinite(Date.parse(session.startedAt))
		&& Array.isArray(session.transitions)
		&& (session.submittedAt === undefined || (typeof session.submittedAt === 'string' && Number.isFinite(Date.parse(session.submittedAt))))
		&& (session.interruptedSince === undefined || (typeof session.interruptedSince === 'string' && Number.isFinite(Date.parse(session.interruptedSince))))
		&& typeof session.activityEventCount === 'number'
		&& Number.isFinite(session.activityEventCount)
		&& typeof session.totalPausedMs === 'number'
		&& Number.isFinite(session.totalPausedMs)
		&& typeof session.totalInterruptedMs === 'number'
		&& Number.isFinite(session.totalInterruptedMs)
		&& session.transitions.every(isSessionTransition);
}

function isAssignmentDetails(value: unknown): boolean {
	if (typeof value !== 'object' || value === null) {return false;}
	const details = value as Record<string, unknown>;
	return typeof details.title === 'string'
		&& typeof details.assignmentId === 'string'
		&& typeof details.courseName === 'string'
		&& (details.studentIdentifier === undefined || typeof details.studentIdentifier === 'string')
		&& (details.aiAssistancePolicy === 'allowed'
			|| details.aiAssistancePolicy === 'restricted'
			|| details.aiAssistancePolicy === 'not-allowed'
			|| details.aiAssistancePolicy === 'unspecified');
}

function isSessionTransition(value: unknown): value is AssignmentSession['transitions'][number] {
	if (typeof value !== 'object' || value === null) {return false;}
	const transition = value as Record<string, unknown>;
	return typeof transition.id === 'string'
		&& typeof transition.timestamp === 'string'
		&& Number.isFinite(Date.parse(transition.timestamp))
		&& (transition.type === 'started'
			|| transition.type === 'paused'
			|| transition.type === 'resumed'
			|| transition.type === 'interrupted'
			|| transition.type === 'submitted');
}

function isMissingFile(error: unknown): boolean {
	return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
}

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
