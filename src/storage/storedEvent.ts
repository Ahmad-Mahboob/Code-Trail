import type { ActivityEvent, DocumentChangeRange } from '../activity';
import type { SessionTransition } from '../session';

export interface StoredEvent {
	eventId: string;
	sessionId: string;
	sequenceNumber: number;
	eventType: string;
	timestamp: string;
	source: string;
	filePath?: string;
	metadata: Record<string, unknown>;
}

export function storeActivityEvent(event: ActivityEvent, sequenceNumber: number): StoredEvent {
	const { id, sessionId, sequence: _sequence, timestamp, type, ...rest } = event;
	const filePath = 'filePath' in event ? event.filePath : undefined;
	const metadata = { ...rest } as Record<string, unknown>;
	delete metadata.filePath;
	return {
		eventId: id,
		sessionId,
		sequenceNumber,
		eventType: activityEventType(type),
		timestamp,
		source: activityEventSource(type),
		filePath,
		metadata,
	};
}

export function storeTransition(transition: SessionTransition, sessionId: string, sequenceNumber: number): StoredEvent {
	return {
		eventId: transition.id,
		sessionId,
		sequenceNumber,
		eventType: `SESSION_${transition.type.toUpperCase()}`,
		timestamp: transition.timestamp,
		source: 'CODETRAIL_COMMAND',
		metadata: {},
	};
}

export function hydrateActivityEvent(event: StoredEvent): ActivityEvent | undefined {
	const base = {
		id: event.eventId,
		sessionId: event.sessionId,
		sequence: event.sequenceNumber,
		timestamp: event.timestamp,
	};
	const metadata = event.metadata;
	if (event.eventType === 'DOCUMENT_CHANGED'
		&& typeof event.filePath === 'string'
		&& typeof metadata.documentVersion === 'number'
		&& (metadata.reason === 'undo' || metadata.reason === 'redo' || metadata.reason === 'unknown')
		&& typeof metadata.insertedCharacters === 'number'
		&& typeof metadata.deletedCharacters === 'number'
		&& typeof metadata.insertedLines === 'number'
		&& typeof metadata.deletedLines === 'number'
		&& Array.isArray(metadata.changeRanges)
		&& metadata.changeRanges.every(isDocumentChangeRange)) {
		return {
			...base,
			type: 'documentChange',
			filePath: event.filePath,
			documentVersion: metadata.documentVersion,
			reason: metadata.reason,
			insertedCharacters: metadata.insertedCharacters,
			deletedCharacters: metadata.deletedCharacters,
			insertedLines: metadata.insertedLines,
			deletedLines: metadata.deletedLines,
			changeRanges: metadata.changeRanges,
		};
	}
	if (event.eventType === 'DOCUMENT_SAVED' && typeof event.filePath === 'string' && typeof metadata.documentVersion === 'number') {
		return { ...base, type: 'fileSave', filePath: event.filePath, documentVersion: metadata.documentVersion };
	}
	if (event.eventType === 'SNAPSHOT_CREATED'
		&& typeof event.filePath === 'string'
		&& typeof metadata.documentVersion === 'number'
		&& typeof metadata.snapshotId === 'string'
		&& typeof metadata.contentHash === 'string'
		&& typeof metadata.contentLength === 'number') {
		return {
			...base,
			type: 'snapshotCreated',
			filePath: event.filePath,
			documentVersion: metadata.documentVersion,
			snapshotId: metadata.snapshotId,
			contentHash: metadata.contentHash,
			contentLength: metadata.contentLength,
		};
	}
	if (event.eventType === 'TRACKING_GAP'
		&& typeof metadata.startedAt === 'string'
		&& typeof metadata.endedAt === 'string'
		&& typeof metadata.durationMs === 'number') {
		return { ...base, type: 'trackingGap', startedAt: metadata.startedAt, endedAt: metadata.endedAt, durationMs: metadata.durationMs };
	}
	if ((event.eventType === 'BUILD_STARTED' || event.eventType === 'RUN_STARTED')
		&& typeof event.filePath === 'string' && typeof metadata.operationId === 'string') {
		return { ...base, type: event.eventType === 'BUILD_STARTED' ? 'buildStarted' : 'runStarted', operationId: metadata.operationId, filePath: event.filePath };
	}
	if ((event.eventType === 'BUILD_FINISHED' || event.eventType === 'RUN_FINISHED')
		&& typeof event.filePath === 'string' && typeof metadata.operationId === 'string'
		&& typeof metadata.succeeded === 'boolean' && (typeof metadata.exitCode === 'number' || metadata.exitCode === null)
		&& typeof metadata.durationMs === 'number') {
		return { ...base, type: event.eventType === 'BUILD_FINISHED' ? 'buildFinished' : 'runFinished', operationId: metadata.operationId,
			filePath: event.filePath, succeeded: metadata.succeeded, exitCode: metadata.exitCode, durationMs: metadata.durationMs };
	}
	return undefined;
}

function isDocumentChangeRange(value: unknown): value is DocumentChangeRange {
	if (typeof value !== 'object' || value === null) {return false;}
	const range = value as Partial<DocumentChangeRange>;
	return isLinePosition(range.start)
		&& isLinePosition(range.end)
		&& typeof range.insertedCharacters === 'number'
		&& typeof range.deletedCharacters === 'number'
		&& typeof range.insertedLines === 'number'
		&& typeof range.deletedLines === 'number';
}

function isLinePosition(value: unknown): value is { line: number; character: number } {
	if (typeof value !== 'object' || value === null) {return false;}
	const position = value as { line?: unknown; character?: unknown };
	return typeof position.line === 'number' && typeof position.character === 'number';
}

export function isStoredEvent(value: unknown): value is StoredEvent {
	if (typeof value !== 'object' || value === null) {return false;}
	const event = value as Partial<StoredEvent>;
	return typeof event.eventId === 'string'
		&& event.eventId.length > 0
		&& typeof event.sessionId === 'string'
		&& typeof event.sequenceNumber === 'number'
		&& Number.isSafeInteger(event.sequenceNumber)
		&& event.sequenceNumber > 0
		&& typeof event.eventType === 'string'
		&& typeof event.timestamp === 'string'
		&& Number.isFinite(Date.parse(event.timestamp))
		&& typeof event.source === 'string'
		&& typeof event.metadata === 'object'
		&& event.metadata !== null
		&& !Array.isArray(event.metadata);
}

function activityEventType(type: ActivityEvent['type']): string {
	switch (type) {
		case 'documentChange': return 'DOCUMENT_CHANGED';
		case 'fileSave': return 'DOCUMENT_SAVED';
		case 'snapshotCreated': return 'SNAPSHOT_CREATED';
		case 'trackingGap': return 'TRACKING_GAP';
		case 'buildStarted': return 'BUILD_STARTED';
		case 'buildFinished': return 'BUILD_FINISHED';
		case 'runStarted': return 'RUN_STARTED';
		case 'runFinished': return 'RUN_FINISHED';
	}
}

function activityEventSource(type: ActivityEvent['type']): string {
	switch (type) {
		case 'documentChange': return 'VSCODE_DOCUMENT_EVENT';
		case 'fileSave': return 'VSCODE_SAVE_EVENT';
		case 'snapshotCreated': return 'CODETRAIL_SNAPSHOT';
		case 'trackingGap': return 'CODETRAIL_RECOVERY';
		case 'buildStarted':
		case 'buildFinished':
		case 'runStarted':
		case 'runFinished': return 'CODETRAIL_COMMAND';
	}
}
