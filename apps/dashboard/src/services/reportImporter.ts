import { codeTrailReportSchema, type CodeTrailReport } from '../types/report';

export const MAX_REPORT_SIZE_BYTES = 100 * 1024 * 1024;

export async function importCodeTrailReport(file: File): Promise<CodeTrailReport> {
	if (!file.name.toLowerCase().endsWith('.json') && file.type !== 'application/json') {
		throw new Error('Choose a CodeTrail report with a .json file extension.');
	}
	if (file.size > MAX_REPORT_SIZE_BYTES) {
		throw new Error('This report is larger than 100 MB. Choose a smaller report or split the source workspace into separate sessions.');
	}
	let parsed: unknown;
	try { parsed = JSON.parse(await file.text()); }
	catch { throw new Error('The selected file is not valid JSON. Check that it is a complete CodeTrail report.'); }
	return validateCodeTrailReport(parsed);
}

export function validateCodeTrailReport(value: unknown): CodeTrailReport {
	const result = codeTrailReportSchema.safeParse(value);
	if (!result.success) {
		const issue = result.error.issues[0];
		const path = issue?.path.length ? `${issue.path.join('.')}: ` : '';
		throw new Error(`This file is not a supported CodeTrail report. ${path}${issue?.message ?? 'Required report fields are missing.'}`);
	}
	return result.data;
}
