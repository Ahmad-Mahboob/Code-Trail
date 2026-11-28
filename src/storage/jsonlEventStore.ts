import { appendFile, readFile, writeFile } from 'fs/promises';
import { StoredEvent, isStoredEvent } from './storedEvent';

export class JsonlEventStore {
	private events: StoredEvent[] | undefined;
	private readonly eventIds = new Set<string>();
	private nextSequence = 1;

	constructor(
		readonly filePath: string,
		private readonly onWarning: (message: string) => void,
		private readonly expectedSessionId?: string,
	) {}

	async load(): Promise<readonly StoredEvent[]> {
		if (this.events) {return this.events;}
		let contents: string;
		try {
			contents = await readFile(this.filePath, 'utf8');
		} catch (error) {
			if (isMissingFile(error)) {
				this.events = [];
				return this.events;
			}
			throw error;
		}

		if (contents.length > 0 && !contents.endsWith('\n')) {
			const lastLineBreak = contents.lastIndexOf('\n');
			const finalLine = contents.slice(lastLineBreak + 1);
			let finalLineIsComplete = false;
			try {
				finalLineIsComplete = isStoredEvent(JSON.parse(finalLine));
			} catch {
				finalLineIsComplete = false;
			}
			if (finalLineIsComplete) {
				contents += '\n';
				this.onWarning('Recovered a complete final event record missing its line terminator.');
			} else {
				contents = lastLineBreak < 0 ? '' : contents.slice(0, lastLineBreak + 1);
				this.onWarning('Recovered an incomplete final event line from local CodeTrail storage.');
			}
			await writeFile(this.filePath, contents, 'utf8');
		}

		const loaded: StoredEvent[] = [];
		let lastSequence = 0;
		for (const [index, line] of contents.split('\n').entries()) {
			if (!line.trim()) {continue;}
			let parsed: unknown;
			try {
				parsed = JSON.parse(line);
			} catch {
				this.onWarning(`Skipped a corrupted event record on line ${index + 1}.`);
				continue;
			}
			if (!isStoredEvent(parsed)) {
				this.onWarning(`Skipped an invalid event record on line ${index + 1}.`);
				continue;
			}
			if (this.expectedSessionId && parsed.sessionId !== this.expectedSessionId) {
				this.onWarning(`Skipped event ${parsed.eventId} with a mismatched session ID.`);
				continue;
			}
			if (this.eventIds.has(parsed.eventId)) {
				this.onWarning(`Skipped duplicate event ${parsed.eventId} while recovering local storage.`);
				continue;
			}
			if (parsed.sequenceNumber <= lastSequence) {
				this.onWarning(`Skipped out-of-order event ${parsed.eventId} while recovering local storage.`);
				continue;
			}
			this.eventIds.add(parsed.eventId);
			loaded.push(parsed);
			lastSequence = parsed.sequenceNumber;
			this.nextSequence = Math.max(this.nextSequence, parsed.sequenceNumber + 1);
		}
		this.events = loaded;
		return loaded;
	}

	async append(event: Omit<StoredEvent, 'sequenceNumber'>): Promise<StoredEvent | undefined> {
		await this.load();
		if (this.eventIds.has(event.eventId)) {return undefined;}
		const stored: StoredEvent = { ...event, sequenceNumber: this.nextSequence };
		await appendFile(this.filePath, `${JSON.stringify(stored)}\n`, { encoding: 'utf8' });
		this.nextSequence += 1;
		this.eventIds.add(stored.eventId);
		this.events?.push(stored);
		return stored;
	}
}

function isMissingFile(error: unknown): boolean {
	return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
}
