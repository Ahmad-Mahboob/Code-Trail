import { createHash, randomUUID } from 'crypto';
import { readdir, readFile } from 'fs/promises';
import * as path from 'path';
import { writeJsonAtomically } from './fileUtils';

export interface DocumentSnapshot {
	snapshotId: string;
	sessionId: string;
	filePath: string;
	timestamp: string;
	documentVersion: number;
	contentHash: string;
	contentLength: number;
	content: string;
}

export class SnapshotStore {
	private readonly lastHashByPath = new Map<string, string>();
	private initialized = false;

	constructor(
		private readonly snapshotsPath: string,
		private readonly sessionId: string,
		private readonly onWarning: (message: string) => void,
	) {}

	async initialize(): Promise<void> {
		if (this.initialized) {return;}
		let names: string[];
		try {
			names = await readdir(this.snapshotsPath);
		} catch (error) {
			if (isMissingFile(error)) {
				this.initialized = true;
				return;
			}
			throw error;
		}
		const snapshots: DocumentSnapshot[] = [];
		for (const name of names.filter((entry) => entry.endsWith('.json'))) {
			try {
				const snapshot: unknown = JSON.parse(await readFile(path.join(this.snapshotsPath, name), 'utf8'));
				if (!isSnapshot(snapshot) || snapshot.sessionId !== this.sessionId) {
					this.onWarning(`Skipped invalid snapshot file ${name}.`);
					continue;
				}
				snapshots.push(snapshot);
			} catch {
				this.onWarning(`Skipped unreadable snapshot file ${name}.`);
			}
		}
		snapshots.sort((left, right) => left.timestamp.localeCompare(right.timestamp)
			|| left.documentVersion - right.documentVersion
			|| left.snapshotId.localeCompare(right.snapshotId));
		for (const snapshot of snapshots) {this.lastHashByPath.set(snapshot.filePath, snapshot.contentHash);}
		this.initialized = true;
	}

	async create(filePath: string, documentVersion: number, content: string): Promise<DocumentSnapshot | undefined> {
		await this.initialize();
		const contentHash = createHash('sha256').update(content, 'utf8').digest('hex');
		if (this.lastHashByPath.get(filePath) === contentHash) {return undefined;}
		const snapshot: DocumentSnapshot = {
			snapshotId: randomUUID(),
			sessionId: this.sessionId,
			filePath,
			timestamp: new Date().toISOString(),
			documentVersion,
			contentHash,
			contentLength: Buffer.byteLength(content, 'utf8'),
			content,
		};
		await writeJsonAtomically(path.join(this.snapshotsPath, `${snapshot.snapshotId}.json`), snapshot);
		this.lastHashByPath.set(filePath, contentHash);
		return snapshot;
	}

	async readAll(): Promise<readonly DocumentSnapshot[]> {
		await this.initialize();
		let names: string[];
		try {
			names = await readdir(this.snapshotsPath);
		} catch (error) {
			if (isMissingFile(error)) {return [];}
			throw error;
		}
		const snapshots: DocumentSnapshot[] = [];
		for (const name of names.filter((entry) => entry.endsWith('.json'))) {
			try {
				const snapshot: unknown = JSON.parse(await readFile(path.join(this.snapshotsPath, name), 'utf8'));
				if (isSnapshot(snapshot) && snapshot.sessionId === this.sessionId) {
					snapshots.push(snapshot);
				} else {
					this.onWarning(`Skipped invalid snapshot file ${name}.`);
				}
			} catch {
				this.onWarning(`Skipped unreadable snapshot file ${name}.`);
			}
		}
		return snapshots.sort((left, right) => left.timestamp.localeCompare(right.timestamp));
	}
}

function isSnapshot(value: unknown): value is DocumentSnapshot {
	if (typeof value !== 'object' || value === null) {return false;}
	const snapshot = value as Partial<DocumentSnapshot>;
	return typeof snapshot.snapshotId === 'string'
		&& typeof snapshot.sessionId === 'string'
		&& typeof snapshot.filePath === 'string'
		&& typeof snapshot.timestamp === 'string'
		&& typeof snapshot.documentVersion === 'number'
		&& typeof snapshot.contentHash === 'string'
		&& typeof snapshot.contentLength === 'number'
		&& typeof snapshot.content === 'string'
		&& snapshot.contentLength === Buffer.byteLength(snapshot.content, 'utf8')
		&& snapshot.contentHash === createHash('sha256').update(snapshot.content, 'utf8').digest('hex');
}

function isMissingFile(error: unknown): boolean {
	return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
}
