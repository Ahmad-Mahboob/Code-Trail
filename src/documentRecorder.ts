import * as vscode from 'vscode';
import { isSupportedCodePath, summarizeDocumentChanges, workspaceRelativePath } from './activity';
import { SessionManager } from './session';
import type { SnapshotManager } from './snapshotManager';

export function getTrackedFile(document: vscode.TextDocument): { filePath: string } | undefined {
	if (document.uri.scheme !== 'file') {
		return undefined;
	}
	const workspaceFolder = vscode.workspace.getWorkspaceFolder(document.uri);
	if (!workspaceFolder) {
		return undefined;
	}
	const filePath = workspaceRelativePath(workspaceFolder.uri.fsPath, document.uri.fsPath);
	if (!filePath || !isSupportedCodePath(filePath)) {
		return undefined;
	}
	const configuredLimit = vscode.workspace.getConfiguration('codetrail').get<number>('maxTrackedFileSizeKb', 1024);
	const maxBytes = Math.max(1, Number.isFinite(configuredLimit) ? configuredLimit : 1024) * 1024;
	if (Buffer.byteLength(document.getText(), 'utf8') > maxBytes) {
		return undefined;
	}
	return { filePath };
}

function getChangeReason(reason: vscode.TextDocumentChangeReason | undefined): 'undo' | 'redo' | 'unknown' {
	if (reason === vscode.TextDocumentChangeReason.Undo) {
		return 'undo';
	}
	if (reason === vscode.TextDocumentChangeReason.Redo) {
		return 'redo';
	}
	return 'unknown';
}

export function registerDocumentRecorder(
	context: vscode.ExtensionContext,
	sessions: SessionManager,
	snapshots: SnapshotManager,
): void {
	const changeListener = vscode.workspace.onDidChangeTextDocument((event) => {
		if (sessions.current?.state !== 'active') {
			return;
		}
		const trackedFile = getTrackedFile(event.document);
		if (!trackedFile || event.contentChanges.length === 0) {
			return;
		}
		sessions.recordActivity({
			type: 'documentChange',
			filePath: trackedFile.filePath,
			documentVersion: event.document.version,
			reason: getChangeReason(event.reason),
			...summarizeDocumentChanges(event.contentChanges),
		});
	});

	const saveListener = vscode.workspace.onDidSaveTextDocument((document) => {
		if (sessions.current?.state !== 'active') {
			return;
		}
		const trackedFile = getTrackedFile(document);
		if (!trackedFile) {
			return;
		}
		sessions.recordActivity({
			type: 'fileSave',
			filePath: trackedFile.filePath,
			documentVersion: document.version,
		});
		void snapshots.capture(document).catch((error: unknown) => {
			const message = error instanceof Error ? error.message : String(error);
			void vscode.window.showErrorMessage(`CodeTrail could not snapshot the saved file: ${message}`);
		});
	});

	context.subscriptions.push(changeListener, saveListener);
}
