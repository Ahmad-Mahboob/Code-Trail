import type { StoredEvent } from '../storage/storedEvent';
import type { ReviewIndicator } from '../report';

export interface InsertionThreshold { characters: number; lines: number }

export class InsertionAnalyzer {
	constructor(private readonly threshold: InsertionThreshold = { characters: 200, lines: 8 }) {}

	analyze(events: readonly StoredEvent[], generatedAt: string): ReviewIndicator[] {
		return events.filter((event) => event.eventType === 'DOCUMENT_CHANGED'
			&& (number(event, 'insertedCharacters') >= this.threshold.characters || number(event, 'insertedLines') >= this.threshold.lines))
			.map((event) => ({
				indicatorId: `large-insertion-${event.eventId}`,
				code: 'LARGE_INSERTION_OBSERVED',
				severity: 'REVIEW',
				explanation: `A substantial insertion was observed (${number(event, 'insertedCharacters')} characters, ${number(event, 'insertedLines')} lines). The source and origin of the text are unknown; this observation is not proof of copying or misconduct.`,
				evidenceEventIds: [event.eventId], generatedAt, filePath: event.filePath, relevantTime: event.timestamp,
				limitations: ['Edit size alone cannot identify where text came from or who authored it.'],
				metadata: { insertedCharacters: number(event, 'insertedCharacters'), insertedLines: number(event, 'insertedLines') },
			}));
	}
}

function number(event: StoredEvent, key: string): number {
	const value = event.metadata[key];
	return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}
