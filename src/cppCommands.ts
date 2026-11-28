import { execFile } from 'child_process';
import { createHash } from 'crypto';
import { mkdir } from 'fs/promises';
import * as path from 'path';
import * as vscode from 'vscode';
import { SessionManager } from './session';
import { workspaceRelativePath } from './activity';

interface CurrentCppFile {
	document: vscode.TextDocument;
	workspace: vscode.WorkspaceFolder;
	relativePath: string;
}

interface TaskResult { exitCode: number | undefined; durationMs: number; }

export function registerCppCommands(context: vscode.ExtensionContext, sessions: SessionManager): void {
	let lastSuccessfulBuild: { executablePath: string; filePath: string; workspace: vscode.WorkspaceFolder } | undefined;
	const commands = [
		vscode.commands.registerCommand('codetrail.buildCurrentCppFile', async () => {
			const session = sessions.current;
			if (!session || session.state !== 'active') {
				void vscode.window.showWarningMessage('Start or resume an active CodeTrail assignment session before building.');
				return;
			}
			const current = getCurrentCppFile();
			if (!current) {
				void vscode.window.showWarningMessage('Open a .cpp source file inside the current workspace before building.');
				return;
			}
			if (current.document.isDirty && !(await current.document.save())) {
				void vscode.window.showWarningMessage('Save the current C++ file before building it with CodeTrail.');
				return;
			}
			const configured = vscode.workspace.getConfiguration('codetrail').get<string>('cppCompiler', 'g++').trim();
			if (!configured) {
				void vscode.window.showErrorMessage('No C++ compiler is configured. Set CodeTrail › Cpp Compiler to an installed compiler such as g++ or clang++.');
				return;
			}
			try {
				await checkCompiler(configured);
			} catch {
				void vscode.window.showErrorMessage(`CodeTrail could not find or run the configured C++ compiler "${configured}". Install a compiler or set CodeTrail › Cpp Compiler to its executable path.`);
				return;
			}
			const outputDirectory = path.join(current.workspace.uri.fsPath, '.codetrail-build');
			const outputName = createHash('sha256').update(current.relativePath).digest('hex').slice(0, 12)
				+ (process.platform === 'win32' ? '.exe' : '');
			const executablePath = path.join(outputDirectory, outputName);
			const operationId = createHash('sha256').update(`${session.sessionId}:${Date.now()}:${current.relativePath}`).digest('hex');
			const startedAt = Date.now();
			lastSuccessfulBuild = undefined;
			try {
				await mkdir(outputDirectory, { recursive: true });
				const task = new vscode.Task(
					{ type: 'codetrail-build', operationId }, current.workspace, 'Build Current C++ File', 'CodeTrail',
					new vscode.ProcessExecution(configured, ['-std=c++17', current.document.uri.fsPath, '-o', executablePath], { cwd: current.workspace.uri.fsPath }), [],
				);
				task.presentationOptions = { reveal: vscode.TaskRevealKind.Always, panel: vscode.TaskPanelKind.Dedicated, showReuseMessage: false };
				sessions.recordActivity({ type: 'buildStarted', operationId, filePath: current.relativePath });
				const result = await executeAndWait(task);
				const succeeded = result.exitCode === 0;
				sessions.recordActivity({ type: 'buildFinished', operationId, filePath: current.relativePath,
					succeeded, exitCode: result.exitCode ?? null, durationMs: result.durationMs });
				if (succeeded) {
					lastSuccessfulBuild = { executablePath, filePath: current.relativePath, workspace: current.workspace };
					void vscode.window.showInformationMessage(`CodeTrail build succeeded in ${formatDuration(result.durationMs)}.`);
				} else {
					lastSuccessfulBuild = undefined;
					void vscode.window.showWarningMessage(`CodeTrail build failed${result.exitCode === undefined ? '' : ` with exit code ${result.exitCode}`}. See the CodeTrail build terminal for compiler output.`);
				}
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				sessions.recordActivity({ type: 'buildFinished', operationId, filePath: current.relativePath,
					succeeded: false, exitCode: null, durationMs: Math.max(0, Date.now() - startedAt) });
				lastSuccessfulBuild = undefined;
				void vscode.window.showErrorMessage(`CodeTrail could not start the build task: ${message}`);
			}
		}),
		vscode.commands.registerCommand('codetrail.runLastBuild', async () => {
			const session = sessions.current;
			if (!session || session.state !== 'active') {
				void vscode.window.showWarningMessage('Start or resume an active CodeTrail assignment session before running the program.');
				return;
			}
			const build = lastSuccessfulBuild;
			if (!build) {
				void vscode.window.showWarningMessage('Build a C++ file successfully with CodeTrail before running it.');
				return;
			}
			const operationId = createHash('sha256').update(`${session.sessionId}:run:${Date.now()}:${build.filePath}`).digest('hex');
			const startedAt = Date.now();
			try {
				const task = new vscode.Task(
					{ type: 'codetrail-run', operationId }, build.workspace, 'Run Last Build', 'CodeTrail',
					new vscode.ProcessExecution(build.executablePath, [], { cwd: build.workspace.uri.fsPath }), [],
				);
				task.presentationOptions = { reveal: vscode.TaskRevealKind.Always, panel: vscode.TaskPanelKind.Dedicated, showReuseMessage: false };
				sessions.recordActivity({ type: 'runStarted', operationId, filePath: build.filePath });
				const result = await executeAndWait(task);
				sessions.recordActivity({ type: 'runFinished', operationId, filePath: build.filePath,
					succeeded: result.exitCode === 0, exitCode: result.exitCode ?? null, durationMs: result.durationMs });
				if (result.exitCode === 0) {void vscode.window.showInformationMessage(`CodeTrail program finished in ${formatDuration(result.durationMs)}.`);}
				else {void vscode.window.showWarningMessage(`CodeTrail program exited${result.exitCode === undefined ? '' : ` with code ${result.exitCode}`}. See the CodeTrail run terminal.`);}
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				sessions.recordActivity({ type: 'runFinished', operationId, filePath: build.filePath,
					succeeded: false, exitCode: null, durationMs: Math.max(0, Date.now() - startedAt) });
				void vscode.window.showErrorMessage(`CodeTrail could not start the program: ${message}`);
			}
		}),
	];
	context.subscriptions.push(...commands);
}

function getCurrentCppFile(): CurrentCppFile | undefined {
	const document = vscode.window.activeTextEditor?.document;
	if (!document || document.uri.scheme !== 'file' || path.extname(document.uri.fsPath).toLowerCase() !== '.cpp') {return undefined;}
	const workspace = vscode.workspace.getWorkspaceFolder(document.uri);
	if (!workspace) {return undefined;}
	const relativePath = workspaceRelativePath(workspace.uri.fsPath, document.uri.fsPath);
	return relativePath ? { document, workspace, relativePath } : undefined;
}

function checkCompiler(executable: string): Promise<void> {
	return new Promise((resolve, reject) => {
		execFile(executable, ['--version'], { timeout: 5000, windowsHide: true }, (error) => error ? reject(error) : resolve());
	});
}

function executeAndWait(task: vscode.Task): Promise<TaskResult> {
	const startedAt = Date.now();
	return new Promise((resolve, reject) => {
		let execution: vscode.TaskExecution | undefined;
		let settled = false;
		const earlyEvents: vscode.TaskProcessEndEvent[] = [];
		const finish = (exitCode: number | undefined): void => {
			if (settled) {return;}
			settled = true;
			disposable.dispose();
			resolve({ exitCode, durationMs: Math.max(0, Date.now() - startedAt) });
		};
		const disposable = vscode.tasks.onDidEndTaskProcess((event) => {
			if (execution && event.execution === execution) {finish(event.exitCode);}
			else {earlyEvents.push(event);}
		});
		void vscode.tasks.executeTask(task).then((startedExecution) => {
			execution = startedExecution;
			const early = earlyEvents.find((event) => event.execution === startedExecution);
			if (early) {finish(early.exitCode);}
		}, (error: unknown) => {
			settled = true;
			disposable.dispose();
			reject(error);
		});
	});
}

function formatDuration(milliseconds: number): string {
	return `${(milliseconds / 1000).toFixed(1)}s`;
}
