import * as vscode from 'vscode';
import {
	AiAssistancePolicy,
	AssignmentDetails,
	SessionManager,
} from './session';
import { LocalStorageManager } from './storage/localStorageManager';
import { SnapshotManager } from './snapshotManager';
import { ReportGenerator } from './analysis/reportGenerator';

const policyOptions: ReadonlyArray<{ label: string; description: string; value: AiAssistancePolicy }> = [
	{ label: 'Allowed', description: 'AI assistance is permitted for this assignment.', value: 'allowed' },
	{ label: 'Restricted', description: 'AI assistance is permitted with restrictions.', value: 'restricted' },
	{ label: 'Not allowed', description: 'AI assistance is not permitted.', value: 'not-allowed' },
	{ label: 'Not specified', description: 'No policy has been provided.', value: 'unspecified' },
];

async function collectAssignmentDetails(): Promise<AssignmentDetails | undefined> {
	const values = await collectAssignmentText();
	if (!values) { return undefined; }
	const policy = await vscode.window.showQuickPick(policyOptions, {
		placeHolder: 'Select the assignment AI assistance policy',
		ignoreFocusOut: true,
	});
	if (!policy) { return undefined; }

	return {
		title: values[0],
		assignmentId: values[1],
		courseName: values[2],
		studentIdentifier: values[3] || undefined,
		aiAssistancePolicy: policy.value,
	};
}

function collectAssignmentText(): Promise<[string, string, string, string] | undefined> {
	const steps = [
		{ label: 'Assignment title', placeholder: 'e.g. Number Guessing Game', required: true },
		{ label: 'Assignment ID', placeholder: 'e.g. CS101-A1', required: true },
		{ label: 'Course name', placeholder: 'e.g. Introduction to Programming', required: true },
		{ label: 'Student identifier (optional)', placeholder: 'Leave blank to omit', required: false },
	] as const;
	return new Promise((resolve) => {
		const input = vscode.window.createInputBox();
		const values: string[] = [];
		let step = 0;
		let completed = false;
		input.title = 'Start CodeTrail Assignment';
		input.totalSteps = steps.length;
		input.ignoreFocusOut = true;
		const showStep = (): void => {
			input.step = step + 1;
			input.prompt = steps[step].label;
			input.placeholder = steps[step].placeholder;
			input.value = '';
			input.validationMessage = undefined;
		};
		input.onDidAccept(() => {
			const value = input.value.trim();
			if (steps[step].required && !value) {
				input.validationMessage = `${steps[step].label} is required.`;
				return;
			}
			values.push(value);
			step += 1;
			if (step < steps.length) {
				showStep();
				return;
			}
			completed = true;
			input.hide();
			resolve(values as [string, string, string, string]);
		});
		input.onDidHide(() => {
			input.dispose();
			if (!completed) {resolve(undefined);}
		});
		showStep();
		input.show();
	});
}

function formatDuration(milliseconds: number): string {
	const totalSeconds = Math.floor(milliseconds / 1000);
	const hours = Math.floor(totalSeconds / 3600);
	const minutes = Math.floor((totalSeconds % 3600) / 60);
	const seconds = totalSeconds % 60;
	return hours > 0
		? `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`
		: `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
}

export function registerAssignmentCommands(
	context: vscode.ExtensionContext,
	sessions: SessionManager,
	storage: LocalStorageManager,
	snapshots: SnapshotManager,
): void {
	const persistReport = async (session: NonNullable<SessionManager['current']>): Promise<void> => {
		await storage.flush();
		const [events, sourceSnapshots] = await Promise.all([storage.loadEvents(session.sessionId), storage.loadSnapshots(session.sessionId)]);
		const report = new ReportGenerator().generate(session, storage.workspaceKey, events, sourceSnapshots);
		await storage.saveReport(report);
		await storage.flush();
	};
	const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
	status.name = 'CodeTrail Recording Status';

	const updateStatus = (): void => {
		const session = sessions.current;
		if (!session) {
			status.hide();
			return;
		}
		const icon = session.state === 'active' ? '$(record)' : session.state === 'paused' ? '$(debug-pause)' : session.state === 'interrupted' ? '$(warning)' : '$(check)';
		status.text = `${icon} CodeTrail: ${session.state} | ${formatDuration(sessions.activeDurationMs())} | ${session.activityEventCount} events`;
		status.tooltip = `${session.details.title} (${session.details.assignmentId}) - ${session.state}`;
		status.command = session.state === 'active'
			? 'codetrail.pauseRecording'
			: session.state === 'paused' ? 'codetrail.resumeRecording'
				: session.state === 'interrupted' ? 'codetrail.recoverInterruptedSession' : undefined;
		status.show();
	};

	const commands: vscode.Disposable[] = [
		vscode.commands.registerCommand('codetrail.showStorageLocation', async () => {
			const choice = await vscode.window.showInformationMessage(
				`CodeTrail session data is stored locally in: ${storage.storagePath}`,
				'Open Folder',
			);
			if (choice === 'Open Folder') {
				await vscode.env.openExternal(vscode.Uri.file(storage.storagePath));
			}
		}),
		vscode.commands.registerCommand('codetrail.exportSessionReport', async () => {
			try {
				const completed = await storage.listSubmittedSessions();
				if (!completed.length) { void vscode.window.showInformationMessage('No submitted CodeTrail sessions are available to export.'); return; }
				const selected = await vscode.window.showQuickPick(completed.map((session) => ({
					label: session.details.title, description: `${session.details.assignmentId} | ${session.submittedAt ?? ''}`, session,
				})), { placeHolder: 'Choose a submitted session report to export' });
				if (!selected) {return;}
				let report = await storage.loadReport(selected.session.sessionId);
				if (!report) {
					const [events, sourceSnapshots] = await Promise.all([storage.loadEvents(selected.session.sessionId), storage.loadSnapshots(selected.session.sessionId)]);
					report = new ReportGenerator().generate(selected.session, storage.workspaceKey, events, sourceSnapshots);
					await storage.saveReport(report);
				}
				const destination = await vscode.window.showSaveDialog({ defaultUri: vscode.Uri.file(`${selected.session.details.assignmentId}-codetrail-report.json`),
					filters: { 'JSON report': ['json'] }, saveLabel: 'Export CodeTrail report' });
				if (!destination) {return;}
				await vscode.workspace.fs.writeFile(destination, Buffer.from(`${JSON.stringify(report, null, 2)}\n`, 'utf8'));
				void vscode.window.showInformationMessage(`CodeTrail report exported to ${destination.fsPath}. It includes stored source snapshots.`);
			} catch (error) { void vscode.window.showErrorMessage(`Could not export CodeTrail report: ${error instanceof Error ? error.message : String(error)}`); }
		}),
		vscode.commands.registerCommand('codetrail.startAssignment', async () => {
			const existing = sessions.current;
			if (existing && existing.state !== 'submitted') {
				const message = existing.state === 'interrupted'
					? 'An interrupted CodeTrail session must be resumed or finalized first.'
					: 'A CodeTrail assignment session is already in progress.';
				void vscode.window.showWarningMessage(message);
				return;
			}
			if (!vscode.workspace.workspaceFolders?.length) {
				void vscode.window.showWarningMessage('Open the assignment workspace before starting a CodeTrail session.');
				return;
			}
			const details = await collectAssignmentDetails();
			if (!details) { return; }
			const confirmation = await vscode.window.showInformationMessage(
				'While active, CodeTrail stores local event metadata and snapshots of supported C/C++ files in this workspace. Snapshots include source contents when a file is first included, after a save, when changed at the snapshot interval, and at submission. Event metadata includes edit sizes, ranges, versions, undo/redo reason when available, and saves. It does not record global keyboard activity or activity from unrelated applications.',
				{ modal: true, detail: `${details.title} | ${details.courseName}` },
				'Start recording',
			);
			if (confirmation !== 'Start recording') { return; }
			const session = sessions.start(details);
			updateStatus();
			try {
				await snapshots.captureOpenDocuments();
				await storage.flush();
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				void vscode.window.showErrorMessage(`Session started, but CodeTrail could not confirm local storage: ${message}`);
				return;
			}
			void vscode.window.showInformationMessage(`Recording started for "${session.details.title}".`);
		}),
		vscode.commands.registerCommand('codetrail.pauseRecording', async () => {
			try {
				const session = sessions.pause();
				updateStatus();
				await storage.flush();
				void vscode.window.showInformationMessage(`Recording paused for "${session.details.title}".`);
			} catch (error) {
				void vscode.window.showWarningMessage(error instanceof Error ? error.message : 'Unable to pause recording.');
			}
		}),
		vscode.commands.registerCommand('codetrail.resumeRecording', async () => {
			try {
				const session = sessions.resume();
				updateStatus();
				await storage.flush();
				void vscode.window.showInformationMessage(`Recording resumed for "${session.details.title}".`);
			} catch (error) {
				void vscode.window.showWarningMessage(error instanceof Error ? error.message : 'Unable to resume recording.');
			}
		}),
		vscode.commands.registerCommand('codetrail.submitAssignment', async () => {
			const current = sessions.current;
			if (!current || current.state === 'submitted') {
				void vscode.window.showWarningMessage('There is no active assignment session to submit.');
				return;
			}
			if (current.state === 'interrupted') {
				void vscode.window.showWarningMessage('Recover the interrupted session before submitting it.');
				return;
			}
			const confirmation = await vscode.window.showWarningMessage(
				`Submit "${current.details.title}" and finalize this session?`,
				{ modal: true },
				'Submit Assignment',
			);
			if (confirmation !== 'Submit Assignment') { return; }
			try {
				if (sessions.current?.state === 'paused') {
					sessions.resume();
				}
				await snapshots.captureOpenDocuments();
				const session = sessions.submit();
				updateStatus();
				await storage.flush();
				await persistReport(session);
				void vscode.window.showInformationMessage(`Assignment session submitted at ${session.submittedAt}.`);
			} catch (error) {
				void vscode.window.showWarningMessage(error instanceof Error ? error.message : 'Unable to submit assignment.');
			}
		}),
		vscode.commands.registerCommand('codetrail.recoverInterruptedSession', async () => {
			const current = sessions.current;
			if (!current || current.state !== 'interrupted') {
				void vscode.window.showInformationMessage('There is no interrupted CodeTrail session to recover.');
				return;
			}
			const choice = await vscode.window.showWarningMessage(
				`An unfinished session for "${current.details.title}" was found. Resume recording or finalize the interrupted session?`,
				{ modal: true },
				'Resume Recording',
				'Finalize Session',
			);
			try {
				if (choice === 'Resume Recording') {
					sessions.resumeInterrupted();
					await snapshots.captureOpenDocuments();
					await storage.flush();
					updateStatus();
					void vscode.window.showInformationMessage('Recording resumed. The interruption is recorded as a coverage gap.');
				} else if (choice === 'Finalize Session') {
					sessions.resumeInterrupted();
					await snapshots.captureOpenDocuments();
					const submitted = sessions.submit();
					await storage.flush();
					await persistReport(submitted);
					updateStatus();
					void vscode.window.showInformationMessage(`Interrupted session finalized at ${submitted.submittedAt}.`);
				}
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				void vscode.window.showErrorMessage(`CodeTrail could not recover the session: ${message}`);
			}
		}),
	];

	const timer = setInterval(updateStatus, 1000);
	context.subscriptions.push(...commands, status, { dispose: () => clearInterval(timer) });
	updateStatus();
}
