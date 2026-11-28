import * as assert from 'assert';
import * as vscode from 'vscode';

suite('Extension Test Suite', () => {
	test('extension is present and session commands are registered', async () => {
		const extension = vscode.extensions.getExtension('undefined_publisher.codetrail');
		assert.ok(extension, 'CodeTrail extension should be discoverable in the Extension Host');
		await extension.activate();

		const commands = await vscode.commands.getCommands(true);
		for (const command of [
			'codetrail.verifySetup',
			'codetrail.startAssignment',
			'codetrail.pauseRecording',
			'codetrail.resumeRecording',
			'codetrail.submitAssignment',
			'codetrail.recoverInterruptedSession',
			'codetrail.showStorageLocation',
			'codetrail.exportSessionReport',
			'codetrail.buildCurrentCppFile',
			'codetrail.runLastBuild',
		]) {
			assert.ok(commands.includes(command), `${command} should be registered`);
		}
	});
});
