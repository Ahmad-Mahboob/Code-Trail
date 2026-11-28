import * as assert from 'assert';
import { readFile } from 'fs/promises';
import * as path from 'path';

suite('Privacy boundaries', () => {
	test('collects document events only through the VS Code workspace API', async () => {
		const source = await readFile(path.resolve(process.cwd(), 'src/documentRecorder.ts'), 'utf8');
		assert.match(source, /workspace\.onDidChangeTextDocument/);
		assert.match(source, /workspace\.onDidSaveTextDocument/);
		assert.doesNotMatch(source, /(?:window|document)\.addEventListener\s*\(\s*['"]key(?:down|up|press)/i);
		assert.doesNotMatch(source, /navigator\.clipboard|clipboardData|readText\s*\(/i);
	});

	test('dashboard source does not send imported reports to a remote service', async () => {
		const app = await readFile(path.resolve(process.cwd(), 'apps/dashboard/src/App.tsx'), 'utf8');
		const importer = await readFile(path.resolve(process.cwd(), 'apps/dashboard/src/services/reportImporter.ts'), 'utf8');
		assert.doesNotMatch(`${app}\n${importer}`, /\bfetch\s*\(|XMLHttpRequest|navigator\.sendBeacon/i);
		assert.match(app, /Reports are processed in this browser and are not uploaded/);
	});
});
