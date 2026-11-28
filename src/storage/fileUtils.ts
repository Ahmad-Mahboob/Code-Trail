import { mkdir, rename, rm, writeFile } from 'fs/promises';
import * as path from 'path';
import { randomUUID } from 'crypto';

export async function ensureDirectory(directoryPath: string): Promise<void> {
	await mkdir(directoryPath, { recursive: true });
}

export async function writeJsonAtomically(filePath: string, value: unknown): Promise<void> {
	await ensureDirectory(path.dirname(filePath));
	const temporaryPath = `${filePath}.${randomUUID()}.tmp`;
	await writeFile(temporaryPath, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
	try {
		await rename(temporaryPath, filePath);
	} catch (error) {
		await rm(temporaryPath, { force: true }).catch(() => undefined);
		throw error;
	}
}
