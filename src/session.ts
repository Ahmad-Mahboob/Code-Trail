import { randomUUID } from 'crypto';
import type { ActivityEvent, ActivityEventInput } from './activity';

export type SessionState = 'active' | 'paused' | 'interrupted' | 'submitted';

export type AiAssistancePolicy = 'allowed' | 'restricted' | 'not-allowed' | 'unspecified';

export interface AssignmentDetails {
	title: string;
	assignmentId: string;
	courseName: string;
	studentIdentifier?: string;
	aiAssistancePolicy: AiAssistancePolicy;
}

export type SessionTransitionType = 'started' | 'paused' | 'resumed' | 'interrupted' | 'submitted';

export interface SessionTransition {
	id: string;
	type: SessionTransitionType;
	timestamp: string;
}

export type SessionMutation =
	| { kind: 'transition'; session: AssignmentSession; transition: SessionTransition }
	| { kind: 'activity'; session: AssignmentSession; event: ActivityEvent };

export interface AssignmentSession {
	readonly sessionId: string;
	readonly details: Readonly<AssignmentDetails>;
	readonly state: SessionState;
	readonly startedAt: string;
	readonly submittedAt?: string;
	readonly interruptedSince?: string;
	readonly totalPausedMs: number;
	readonly totalInterruptedMs: number;
	readonly transitions: readonly SessionTransition[];
	readonly activityEventCount: number;
}

export class InvalidSessionTransitionError extends Error {
	constructor(action: string, state: SessionState | undefined) {
		super(`Cannot ${action} while the session is ${state ?? 'not started'}.`);
		this.name = 'InvalidSessionTransitionError';
	}
}

interface MutableSession {
	sessionId: string;
	details: AssignmentDetails;
	state: SessionState;
	startedAtMs: number;
	pausedAtMs?: number;
	interruptedAtMs?: number;
	interruptedSinceMs?: number;
	submittedAt?: string;
	totalPausedMs: number;
	totalInterruptedMs: number;
	transitions: SessionTransition[];
	activityEvents: ActivityEvent[];
	nextActivitySequence: number;
}

export class SessionManager {
	private session: MutableSession | undefined;
	private readonly listeners = new Set<(mutation: SessionMutation) => void>();

	constructor(private readonly now: () => number = Date.now) {}

	get current(): AssignmentSession | undefined {
		return this.session ? this.toSnapshot(this.session) : undefined;
	}

	subscribe(listener: (mutation: SessionMutation) => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	start(details: AssignmentDetails): AssignmentSession {
		if (this.session && this.session.state !== 'submitted') {
			throw new InvalidSessionTransitionError('start another assignment', this.session.state);
		}
		const timestamp = this.now();
		this.session = {
			sessionId: randomUUID(),
			details: { ...details },
			state: 'active',
			startedAtMs: timestamp,
			totalPausedMs: 0,
			transitions: [],
			activityEvents: [],
			nextActivitySequence: 1,
			totalInterruptedMs: 0,
		};
		this.addTransition(this.session, 'started', timestamp);
		return this.toSnapshot(this.session);
	}

	restoreInterrupted(snapshot: AssignmentSession, events: readonly ActivityEvent[]): AssignmentSession {
		if (this.session && this.session.state !== 'submitted') {
			throw new InvalidSessionTransitionError('restore an interrupted assignment', this.session.state);
		}
		const timestamp = this.now();
		let totalPausedMs = snapshot.totalPausedMs;
		let totalInterruptedMs = snapshot.totalInterruptedMs;
		let interruptedSinceMs: number;
		if (snapshot.state === 'paused') {
			const pausedTransition = [...snapshot.transitions].reverse().find(({ type }) => type === 'paused');
			if (pausedTransition) {
				totalPausedMs += Math.max(0, timestamp - Date.parse(pausedTransition.timestamp));
			}
			interruptedSinceMs = timestamp;
		} else if (snapshot.state === 'interrupted') {
			const lastInterrupted = snapshot.interruptedSince
				? Date.parse(snapshot.interruptedSince)
				: Date.parse([...snapshot.transitions].reverse().find(({ type }) => type === 'interrupted')?.timestamp ?? new Date(timestamp).toISOString());
			interruptedSinceMs = Number.isFinite(lastInterrupted) ? lastInterrupted : timestamp;
		} else {
			const lastObservedTimestamp = Math.max(
				...snapshot.transitions.map(({ timestamp: itemTimestamp }) => Date.parse(itemTimestamp)),
				...events.map(({ timestamp: itemTimestamp }) => Date.parse(itemTimestamp)),
			);
			interruptedSinceMs = Number.isFinite(lastObservedTimestamp) ? lastObservedTimestamp : timestamp;
		}
		this.session = {
			sessionId: snapshot.sessionId,
			details: { ...snapshot.details },
			state: 'interrupted',
			startedAtMs: Date.parse(snapshot.startedAt),
			totalPausedMs,
			totalInterruptedMs,
			transitions: snapshot.transitions.map((transition) => ({ ...transition })),
			activityEvents: events.map((event) => this.cloneActivityEvent(event)),
			nextActivitySequence: Math.max(0, ...events.map((event) => event.sequence)) + 1,
			interruptedAtMs: timestamp,
			interruptedSinceMs,
		};
		this.addTransition(this.session, 'interrupted', timestamp);
		return this.toSnapshot(this.session);
	}

	resumeInterrupted(): AssignmentSession {
		const session = this.requireState('interrupted', 'resume interrupted recording');
		const resumedAt = this.now();
		const interruptedAt = session.interruptedSinceMs ?? session.interruptedAtMs ?? resumedAt;
		const gapDuration = Math.max(0, resumedAt - interruptedAt);
		session.totalInterruptedMs += gapDuration;
		session.interruptedAtMs = undefined;
		session.interruptedSinceMs = undefined;
		session.state = 'active';
		this.addTransition(session, 'resumed', resumedAt);
		this.recordActivity({
			type: 'trackingGap',
			startedAt: new Date(interruptedAt).toISOString(),
			endedAt: new Date(resumedAt).toISOString(),
			durationMs: gapDuration,
		});
		return this.toSnapshot(session);
	}

	recordActivity(input: ActivityEventInput): ActivityEvent | undefined {
		const session = this.session;
		if (!session || session.state !== 'active') {
			return undefined;
		}
		const event: ActivityEvent = {
			...input,
			id: randomUUID(),
			sessionId: session.sessionId,
			sequence: session.nextActivitySequence++,
			timestamp: new Date(this.now()).toISOString(),
		};
		session.activityEvents.push(event);
		const snapshot = this.cloneActivityEvent(event);
		this.notify({ kind: 'activity', session: this.toSnapshot(session), event: snapshot });
		return snapshot;
	}

	getActivityEvents(): readonly ActivityEvent[] {
		return this.session?.activityEvents.map((event) => this.cloneActivityEvent(event)) ?? [];
	}

	pause(): AssignmentSession {
		const session = this.requireState('active', 'pause recording');
		const timestamp = this.now();
		session.state = 'paused';
		session.pausedAtMs = timestamp;
		this.addTransition(session, 'paused', timestamp);
		return this.toSnapshot(session);
	}

	resume(): AssignmentSession {
		const session = this.requireState('paused', 'resume recording');
		const timestamp = this.now();
		session.totalPausedMs += timestamp - (session.pausedAtMs ?? timestamp);
		session.pausedAtMs = undefined;
		session.state = 'active';
		this.addTransition(session, 'resumed', timestamp);
		return this.toSnapshot(session);
	}

	submit(): AssignmentSession {
		const session = this.session;
		if (!session || session.state === 'submitted') {
			throw new InvalidSessionTransitionError('submit assignment', session?.state);
		}
		const timestamp = this.now();
		if (session.state === 'paused') {
			session.totalPausedMs += timestamp - (session.pausedAtMs ?? timestamp);
			session.pausedAtMs = undefined;
		}
		if (session.state === 'interrupted') {
			const interruptedAt = session.interruptedSinceMs ?? session.interruptedAtMs ?? timestamp;
			const gapDuration = Math.max(0, timestamp - interruptedAt);
			session.totalInterruptedMs += gapDuration;
			session.interruptedAtMs = undefined;
			session.interruptedSinceMs = undefined;
			session.state = 'active';
			this.recordActivity({
				type: 'trackingGap',
				startedAt: new Date(interruptedAt).toISOString(),
				endedAt: new Date(timestamp).toISOString(),
				durationMs: gapDuration,
			});
		}
		session.state = 'submitted';
		session.submittedAt = new Date(timestamp).toISOString();
		this.addTransition(session, 'submitted', timestamp);
		return this.toSnapshot(session);
	}

	activeDurationMs(at = this.now()): number {
		const session = this.session;
		if (!session) {
			return 0;
		}
		const stoppedAt = session.state === 'submitted' ? Date.parse(session.submittedAt ?? '') : at;
		const openPauseMs = session.state === 'paused' ? at - (session.pausedAtMs ?? at) : 0;
		const openInterruptionMs = session.state === 'interrupted' ? at - (session.interruptedSinceMs ?? at) : 0;
		return Math.max(0, stoppedAt - session.startedAtMs - session.totalPausedMs - session.totalInterruptedMs - openPauseMs - openInterruptionMs);
	}

	private requireState(state: SessionState, action: string): MutableSession {
		if (!this.session || this.session.state !== state) {
			throw new InvalidSessionTransitionError(action, this.session?.state);
		}
		return this.session;
	}

	private toSnapshot(session: MutableSession): AssignmentSession {
		return {
			sessionId: session.sessionId,
			details: Object.freeze({ ...session.details }),
			state: session.state,
			startedAt: new Date(session.startedAtMs).toISOString(),
			submittedAt: session.submittedAt,
			interruptedSince: session.interruptedSinceMs === undefined ? undefined : new Date(session.interruptedSinceMs).toISOString(),
			totalPausedMs: session.totalPausedMs,
			totalInterruptedMs: session.totalInterruptedMs,
			transitions: session.transitions.map((transition) => ({ ...transition })),
			activityEventCount: session.activityEvents.length,
		};
	}

	private cloneActivityEvent(event: ActivityEvent): ActivityEvent {
		if (event.type !== 'documentChange') {
			return { ...event };
		}
		return {
			...event,
			changeRanges: event.changeRanges.map((range) => ({
				...range,
				start: { ...range.start },
				end: { ...range.end },
			})),
		};
	}

	private addTransition(session: MutableSession, type: SessionTransitionType, timestamp: number): void {
		const transition = { id: randomUUID(), type, timestamp: new Date(timestamp).toISOString() };
		session.transitions.push(transition);
		this.notify({ kind: 'transition', session: this.toSnapshot(session), transition: { ...transition } });
	}

	private notify(mutation: SessionMutation): void {
		for (const listener of this.listeners) {
			listener(mutation);
		}
	}
}
