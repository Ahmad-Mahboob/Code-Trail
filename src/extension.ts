import { createHash } from 'crypto';
import * as vscode from 'vscode';
import { registerAssignmentCommands } from './assignmentCommands';
import { registerDocumentRecorder } from './documentRecorder';
import { SessionManager } from './session';
import { SnapshotManager } from './snapshotManager';
import { LocalStorageManager } from './storage/localStorageManager';
import { registerCppCommands } from './cppCommands';

let activeStorage: LocalStorageManager | undefined;
let storageWarningShown = false;

export async function activate(context: vscode.ExtensionContext): Promise<void> {
	const output = vscode.window.createOutputChannel('CodeTrail Storage');
	context.subscriptions.push(output);
	const workspaceKey = getWorkspaceKey() ?? 'no-workspace';
	const storage = new LocalStorageManager(
		context.globalStorageUri.fsPath,
		workspaceKey,
		(error) => { void vscode.window.showErrorMessage(`CodeTrail local storage error: ${error.message}`); },
		(warning) => {
			output.appendLine(warning);
			if (!storageWarningShown) {
				storageWarningShown = true;
				void vscode.window.showWarningMessage(warning);
			}
		},
	);
	activeStorage = storage;
	try {
		await storage.initialize();
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		void vscode.window.showErrorMessage(`CodeTrail could not initialize local storage: ${message}`);
	}

	const sessions = new SessionManager();
	context.subscriptions.push(storage.attach(sessions));
	const snapshots = new SnapshotManager(sessions, storage);
	snapshots.register(context);
	registerAssignmentCommands(context, sessions, storage, snapshots);
	registerDocumentRecorder(context, sessions, snapshots);
	registerCppCommands(context, sessions);

	try {
		const recoverable = await storage.loadUnfinishedSessions();
		if (recoverable[0]) {
			const restored = sessions.restoreInterrupted(recoverable[0].session, recoverable[0].activityEvents);
			await storage.flush();
			void vscode.window.showWarningMessage(
				`CodeTrail found an unfinished session for "${restored.details.title}". Choose how to recover it.`,
				'Recover Session',
			).then((choice) => {
				if (choice === 'Recover Session') {
					void vscode.commands.executeCommand('codetrail.recoverInterruptedSession');
				}
			});
		}
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		void vscode.window.showErrorMessage(`CodeTrail could not recover local session data: ${message}`);
	}

	const setupCommand = vscode.commands.registerCommand('codetrail.verifySetup', () => {
		void vscode.window.showInformationMessage(
			'CodeTrail is installed and ready. Assignment sessions and local activity storage are available in this VS Code window.',
		);
	});
	context.subscriptions.push(setupCommand);
}

export async function deactivate(): Promise<void> {
	await activeStorage?.flush().catch(() => undefined);
	activeStorage = undefined;
}

function getWorkspaceKey(): string | undefined {
	const folders = vscode.workspace.workspaceFolders;
	if (!folders?.length) {return undefined;}
	const identity = vscode.workspace.workspaceFile?.toString()
		?? folders.map((folder) => folder.uri.toString()).sort().join('\n');
	return createHash('sha256').update(identity, 'utf8').digest('hex');
}
