import * as assert from 'assert';
import {
	isSupportedCodePath,
	summarizeDocumentChanges,
	workspaceRelativePath,
} from '../activity';

suite('Document activity helpers', () => {
	test('summarizes inserted and deleted characters, lines, and ranges', () => {
		const summary = summarizeDocumentChanges([
			{
				range: { start: { line: 0, character: 1 }, end: { line: 1, character: 0 } },
				rangeLength: 4,
				text: 'x\r\ny',
			},
			{
				range: { start: { line: 2, character: 0 }, end: { line: 2, character: 0 } },
				rangeLength: 0,
				text: 'z',
			},
		]);

		assert.strictEqual(summary.insertedCharacters, 5);
		assert.strictEqual(summary.deletedCharacters, 4);
		assert.strictEqual(summary.insertedLines, 1);
		assert.strictEqual(summary.deletedLines, 1);
		assert.strictEqual(summary.changeRanges.length, 2);
	});

	test('accepts only supported source files outside excluded and hidden paths', () => {
		assert.strictEqual(isSupportedCodePath('src/main.cpp'), true);
		assert.strictEqual(isSupportedCodePath('headers/Types.HPP'), true);
		assert.strictEqual(isSupportedCodePath('README.md'), false);
		assert.strictEqual(isSupportedCodePath('node_modules/pkg/index.cpp'), false);
		assert.strictEqual(isSupportedCodePath('.config/main.cpp'), false);
		assert.strictEqual(isSupportedCodePath('src/.private.cpp'), false);
	});

	test('normalizes files within a workspace and rejects outside paths', () => {
		const relative = workspaceRelativePath('D:\\class\\assignment', 'D:\\class\\assignment\\src\\main.cpp');
		assert.strictEqual(relative?.replace(/\\/g, '/'), 'src/main.cpp');
		assert.strictEqual(workspaceRelativePath('D:\\class\\assignment', 'D:\\class\\other\\main.cpp'), undefined);
	});
});
