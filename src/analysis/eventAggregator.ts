import type { StoredEvent } from '../storage/storedEvent';
import type { DocumentSnapshot } from '../storage/snapshotStore';

export interface AggregatedFile {
	filePath: string;
	snapshotIds: string[];
	changeCount: number;
	observedSizeChanges: number[];
}

export interface EventAggregate {
	documentChangeCount: number;
	insertionCharacters: number;
	deletionCharacters: number;
	saveCount: number;
	snapshotCount: number;
	editingSessionCount: number;
	distinctFilesModified: number;
	averageEditIntervalMs?: number;
	files: AggregatedFile[];
	snapshotSizeChanges: Array<{ filePath: string; previousLength: number; currentLength: number; delta: number }>;
}

export class EventAggregator {
	aggregate(events: readonly StoredEvent[], snapshots: readonly DocumentSnapshot[]): EventAggregate {
		const sortedEvents = [...events].sort((left, right) => left.sequenceNumber - right.sequenceNumber);
		const files = new Map<string, AggregatedFile>();
		const snapshotSizes = new Map<string, number>();
		const snapshotSizeChanges: EventAggregate['snapshotSizeChanges'] = [];
		const editTimes: number[] = [];
		let documentChangeCount = 0;
		let insertionCharacters = 0;
		let deletionCharacters = 0;
		let saveCount = 0;
		let snapshotCount = 0;
		let priorEditTime: number | undefined;
		let editingSessionCount = 0;

		for (const event of sortedEvents) {
			if (!event.filePath) {continue;}
			const file = getFile(files, event.filePath);
			if (event.eventType === 'DOCUMENT_CHANGED') {
				documentChangeCount += 1;
				file.changeCount += 1;
				insertionCharacters += numericMetadata(event, 'insertedCharacters');
				deletionCharacters += numericMetadata(event, 'deletedCharacters');
				const timestamp = Date.parse(event.timestamp);
				if (Number.isFinite(timestamp)) {
					if (priorEditTime === undefined || timestamp - priorEditTime > 30 * 60 * 1000) {editingSessionCount += 1;}
					if (priorEditTime !== undefined && timestamp >= priorEditTime) {editTimes.push(timestamp - priorEditTime);}
					priorEditTime = timestamp;
				}
			} else if (event.eventType === 'DOCUMENT_SAVED') {
				saveCount += 1;
			} else if (event.eventType === 'SNAPSHOT_CREATED') {
				snapshotCount += 1;
				const snapshotId = stringMetadata(event, 'snapshotId');
				if (snapshotId && !file.snapshotIds.includes(snapshotId)) {file.snapshotIds.push(snapshotId);}
				const currentLength = numericMetadata(event, 'contentLength');
				const previousLength = snapshotSizes.get(event.filePath);
				if (previousLength !== undefined) {
					const delta = currentLength - previousLength;
					file.observedSizeChanges.push(delta);
					snapshotSizeChanges.push({ filePath: event.filePath, previousLength, currentLength, delta });
				}
				snapshotSizes.set(event.filePath, currentLength);
			}
		}

		for (const snapshot of snapshots) {
			const file = getFile(files, snapshot.filePath);
			if (!file.snapshotIds.includes(snapshot.snapshotId)) {file.snapshotIds.push(snapshot.snapshotId);}
		}
		return {
			documentChangeCount,
			insertionCharacters,
			deletionCharacters,
			saveCount,
			snapshotCount,
			editingSessionCount,
			distinctFilesModified: [...files.values()].filter((file) => file.changeCount > 0).length,
			averageEditIntervalMs: editTimes.length > 0 ? editTimes.reduce((total, interval) => total + interval, 0) / editTimes.length : undefined,
			files: [...files.values()].sort((left, right) => left.filePath.localeCompare(right.filePath)),
			snapshotSizeChanges,
		};
	}
}

function getFile(files: Map<string, AggregatedFile>, filePath: string): AggregatedFile {
	let file = files.get(filePath);
	if (!file) {
		file = { filePath, snapshotIds: [], changeCount: 0, observedSizeChanges: [] };
		files.set(filePath, file);
	}
	return file;
}

function numericMetadata(event: StoredEvent, key: string): number {
	const value = event.metadata[key];
	return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function stringMetadata(event: StoredEvent, key: string): string | undefined {
	const value = event.metadata[key];
	return typeof value === 'string' ? value : undefined;
}
