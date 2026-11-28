import * as path from 'path';

export interface LinePosition {
	line: number;
	character: number;
}

export interface DocumentChangeRange {
	start: LinePosition;
	end: LinePosition;
	insertedCharacters: number;
	deletedCharacters: number;
	insertedLines: number;
	deletedLines: number;
}

export interface TextChangeDescriptor {
	range: { start: LinePosition; end: LinePosition };
	rangeLength: number;
	text: string;
}

export interface DocumentChangeSummary {
	insertedCharacters: number;
	deletedCharacters: number;
	insertedLines: number;
	deletedLines: number;
	changeRanges: DocumentChangeRange[];
}

export type DocumentChangeReason = 'undo' | 'redo' | 'unknown';

export interface DocumentChangeActivityInput extends DocumentChangeSummary {
	type: 'documentChange';
	filePath: string;
	documentVersion: number;
	reason: DocumentChangeReason;
}

export interface FileSaveActivityInput {
	type: 'fileSave';
	filePath: string;
	documentVersion: number;
}

export interface SnapshotCreatedActivityInput {
	type: 'snapshotCreated';
	filePath: string;
	documentVersion: number;
	snapshotId: string;
	contentHash: string;
	contentLength: number;
}

export interface TrackingGapActivityInput {
	type: 'trackingGap';
	startedAt: string;
	endedAt: string;
	durationMs: number;
}

export interface BuildStartedActivityInput { type: 'buildStarted'; operationId: string; filePath: string; }
export interface BuildFinishedActivityInput { type: 'buildFinished'; operationId: string; filePath: string; succeeded: boolean; exitCode: number | null; durationMs: number; }
export interface RunStartedActivityInput { type: 'runStarted'; operationId: string; filePath: string; }
export interface RunFinishedActivityInput { type: 'runFinished'; operationId: string; filePath: string; succeeded: boolean; exitCode: number | null; durationMs: number; }

export type ActivityEventInput =
	| DocumentChangeActivityInput
	| FileSaveActivityInput
	| SnapshotCreatedActivityInput
	| TrackingGapActivityInput
	| BuildStartedActivityInput
	| BuildFinishedActivityInput
	| RunStartedActivityInput
	| RunFinishedActivityInput;

export interface ActivityEventBase {
	id: string;
	sessionId: string;
	sequence: number;
	timestamp: string;
}

export type ActivityEvent = ActivityEventInput & ActivityEventBase;

export function summarizeDocumentChanges(changes: readonly TextChangeDescriptor[]): DocumentChangeSummary {
	const changeRanges = changes.map((change): DocumentChangeRange => ({
		start: { line: change.range.start.line, character: change.range.start.character },
		end: { line: change.range.end.line, character: change.range.end.character },
		insertedCharacters: change.text.length,
		deletedCharacters: change.rangeLength,
		insertedLines: countLineBreaks(change.text),
		deletedLines: change.range.end.line - change.range.start.line,
	}));

	return changeRanges.reduce((total, range) => ({
		insertedCharacters: total.insertedCharacters + range.insertedCharacters,
		deletedCharacters: total.deletedCharacters + range.deletedCharacters,
		insertedLines: total.insertedLines + range.insertedLines,
		deletedLines: total.deletedLines + range.deletedLines,
		changeRanges: total.changeRanges,
	}), {
		insertedCharacters: 0,
		deletedCharacters: 0,
		insertedLines: 0,
		deletedLines: 0,
		changeRanges,
	});
}

function countLineBreaks(text: string): number {
	return (text.match(/\r\n|\r|\n/g) ?? []).length;
}

export function workspaceRelativePath(workspacePath: string, filePath: string): string | undefined {
	const relativePath = path.relative(workspacePath, filePath);
	if (!relativePath || relativePath === '..' || relativePath.startsWith(`..${path.sep}`) || path.isAbsolute(relativePath)) {
		return undefined;
	}
	return relativePath.split(path.sep).join('/');
}

const supportedExtensions = new Set(['.c', '.cpp', '.h', '.hpp']);
const excludedDirectories = new Set(['node_modules', '.vscode', '.codetrail', '.codetrail-build', 'dist', 'build', 'out', '.git']);

export function isSupportedCodePath(relativePath: string): boolean {
	const normalizedPath = relativePath.replace(/\\/g, '/');
	const segments = normalizedPath.split('/');
	if (segments.some((segment) => !segment || segment.startsWith('.') || excludedDirectories.has(segment.toLowerCase()))) {
		return false;
	}
	return supportedExtensions.has(path.posix.extname(normalizedPath).toLowerCase());
}
