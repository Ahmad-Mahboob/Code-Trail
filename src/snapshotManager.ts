import * as vscode from 'vscode';
import { getTrackedFile } from './documentRecorder';
import { LocalStorageManager } from './storage/localStorageManager';
import type { SessionManager } from './session';

export class SnapshotManager {
	constructor(
		private readonly sessions: SessionManager,
		private readonly storage: LocalStorageManager,
	) {}

	register(context: vscode.ExtensionContext): void {
		context.subscriptions.push(vscode.workspace.onDidOpenTextDocument((document) => {
			void this.capture(document).catch((error: unknown) => this.reportError(error));
		}));

		const timer = setInterval(() => {
			if (this.sessions.current?.state === 'active') {
				void this.captureOpenDocuments().catch((error: unknown) => this.reportError(error));
			}
		}, this.snapshotIntervalMs());
		context.subscriptions.push({ dispose: () => clearInterval(timer) });
	}

	async captureOpenDocuments(): Promise<void> {
		await Promise.all(vscode.workspace.textDocuments.map((document) => this.capture(document)));
	}

	async capture(document: vscode.TextDocument): Promise<void> {
		const session = this.sessions.current;
		if (!session || session.state !== 'active') {return;}
		const trackedFile = getTrackedFile(document);
		if (!trackedFile) {return;}
		const snapshot = await this.storage.createSnapshot(
			session.sessionId,
			trackedFile.filePath,
			document.version,
			document.getText(),
		);
		if (!snapshot) {return;}
		this.sessions.recordActivity({
			type: 'snapshotCreated',
			filePath: snapshot.filePath,
			documentVersion: snapshot.documentVersion,
			snapshotId: snapshot.snapshotId,
			contentHash: snapshot.contentHash,
			contentLength: snapshot.contentLength,
		});
	}

	private snapshotIntervalMs(): number {
		const seconds = vscode.workspace.getConfiguration('codetrail').get<number>('snapshotIntervalSeconds', 30);
		const validSeconds = Number.isFinite(seconds) ? Math.max(5, Math.min(600, seconds)) : 30;
		return validSeconds * 1000;
	}

	private reportError(error: unknown): void {
		const message = error instanceof Error ? error.message : String(error);
		void vscode.window.showErrorMessage(`CodeTrail could not create a document snapshot: ${message}`);
	}
}
