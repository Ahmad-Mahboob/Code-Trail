import { useMemo, useRef, useState } from 'react';
import { diffLines } from 'diff';
import demoReport from '../../../fixtures/sample-reports/demo-report-gradual.json';
import { importCodeTrailReport, validateCodeTrailReport } from './services/reportImporter';
import type { CodeTrailReport, DocumentSnapshot, ReviewIndicator, StoredEvent } from './types/report';

type View = 'overview' | 'timeline' | 'snapshots';
type EventFilter = 'ALL' | 'EDITS' | 'SAVES' | 'BUILDS' | 'RUNS' | 'SNAPSHOTS' | 'INDICATORS';
const filters: Array<{ id: EventFilter; label: string }> = [
	{ id: 'ALL', label: 'All activity' }, { id: 'EDITS', label: 'Edits' }, { id: 'SAVES', label: 'Saves' },
	{ id: 'BUILDS', label: 'Builds' }, { id: 'RUNS', label: 'Runs' }, { id: 'SNAPSHOTS', label: 'Snapshots' }, { id: 'INDICATORS', label: 'Evidence' },
];

export default function App(): React.JSX.Element {
	const [report, setReport] = useState<CodeTrailReport>();
	const [view, setView] = useState<View>('overview');
	const [selectedIndicator, setSelectedIndicator] = useState<ReviewIndicator>();
	const [selectedEventId, setSelectedEventId] = useState<string>();
	const [filter, setFilter] = useState<EventFilter>('ALL');
	const [error, setError] = useState('');
	const [dragging, setDragging] = useState(false);
	const inputRef = useRef<HTMLInputElement>(null);

	const importFile = async (file?: File): Promise<void> => {
		if (!file) return;
		setError('');
		try {
			const next = await importCodeTrailReport(file);
			setReport(next);
			setSelectedIndicator(undefined);
			setSelectedEventId(undefined);
			setView('overview');
		} catch (caught) {
			setError(caught instanceof Error ? caught.message : 'Could not import this report.');
		}
	};

	const events = useMemo(() => report ? [...report.events].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp)
		|| a.sequenceNumber - b.sequenceNumber) : [], [report]);
	const filteredEvents = events.filter((event) => matchesFilter(event, filter, report?.indicators ?? []));
	const evidenceEvents = selectedIndicator ? events.filter((event) => selectedIndicator.evidenceEventIds.includes(event.eventId)) : [];

	return <div className="app-shell min-h-screen bg-slate-50 text-slate-900" onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
		onDragLeave={(event) => { if (event.currentTarget === event.target) setDragging(false); }}
		onDrop={(event) => { event.preventDefault(); setDragging(false); void importFile(event.dataTransfer.files[0]); }}>
		<input ref={inputRef} className="sr-only" type="file" accept=".json,application/json" onChange={(event) => { void importFile(event.target.files?.[0]); event.target.value = ''; }} />
		<header className="topbar">
			<div className="brand"><div className="brand-mark"><RouteIcon /></div><span>CodeTrail</span><span className="brand-divider" /><span className="brand-context">Instructor review</span></div>
			<div className="topbar-actions">
				<span className="local-chip"><span className="status-dot" /> Local review</span>
				<button className="button button-primary" onClick={() => inputRef.current?.click()}><UploadIcon /> Import report</button>
			</div>
		</header>
		{dragging && <div className="drop-overlay"><div className="drop-card"><UploadIcon /><strong>Drop a CodeTrail report</strong><span>JSON reports are validated before they open.</span></div></div>}
		{!report ? <Welcome error={error} onChoose={() => inputRef.current?.click()} onTrySample={() => {
			try { setError(''); setReport(validateCodeTrailReport(demoReport)); setView('overview'); }
			catch (caught) { setError(caught instanceof Error ? caught.message : 'Could not load the synthetic sample report.'); }
		}} /> : <>
			<aside className="sidebar">
				<div className="sidebar-label">WORKSPACE</div>
				{([['overview', 'Overview', GridIcon], ['timeline', 'Development timeline', TimelineIcon], ['snapshots', 'Snapshots', CodeIcon]] as const).map(([id, label, Icon]) =>
					<button key={id} className={`nav-item ${view === id ? 'active' : ''}`} onClick={() => { setView(id); setSelectedIndicator(undefined); }}><Icon /><span>{label}</span>{id === 'timeline' && <span className="nav-count">{events.length}</span>}</button>)}
				<div className="sidebar-bottom"><div className="sidebar-label">CURRENT REPORT</div><div className="mini-report"><div className="mini-file"><FileIcon /></div><div className="mini-report-text"><strong>{report.session.assignmentTitle || 'Untitled assignment'}</strong><span>{report.session.assignmentId}</span></div></div><button className="text-button" onClick={() => { setReport(undefined); setError(''); }}>Close report</button></div>
			</aside>
			<main className="main-content">
				{error && <div className="inline-error" role="alert"><AlertIcon /><span>{error}</span><button onClick={() => setError('')} aria-label="Dismiss error">×</button></div>}
				{view === 'overview' && <Overview report={report} events={events} onOpenTimeline={() => setView('timeline')} onSelectIndicator={(indicator) => { setSelectedIndicator(indicator); setSelectedEventId(indicator.evidenceEventIds[0]); setView('timeline'); }} />}
				{view === 'timeline' && <Timeline report={report} events={filteredEvents} allEvents={events} filter={filter} onFilter={setFilter} selectedEventId={selectedEventId} onSelectEvent={setSelectedEventId} selectedIndicator={selectedIndicator} evidenceEvents={evidenceEvents} onSelectIndicator={setSelectedIndicator} />}
				{view === 'snapshots' && <Snapshots snapshots={report.snapshots} />}
			</main>
		</>}
		<footer className="global-footer"><span><LockIcon /> Reports are processed in this browser and are not uploaded.</span><span>CodeTrail · Evidence for learning, not verdicts</span></footer>
	</div>;
}

function Welcome({ error, onChoose, onTrySample }: { error: string; onChoose: () => void; onTrySample: () => void }): React.JSX.Element {
	return <main className="welcome-wrap"><div className="welcome-copy"><div className="eyebrow"><span className="eyebrow-line" /> PROCESS REVIEW, WITH CONTEXT</div><h1>See how the work<br /><em>came together.</em></h1><p className="welcome-lead">Review a student's development process through recorded edits, builds, snapshots, and the context around them.</p>
		<button className="button button-primary button-large" onClick={onChoose}><UploadIcon /> Choose a report <span className="button-shortcut">JSON</span></button>
		<button className="button button-quiet button-large" onClick={onTrySample}>Try Sample Report <span className="button-shortcut">Synthetic data</span></button>
		{error && <div className="error-card" role="alert"><AlertIcon /><div><strong>Couldn’t open this report</strong><span>{error}</span></div></div>}
		<div className="privacy-note"><LockIcon /><span><strong>Private by design</strong> · Reports stay on this device. No account or upload required.</span></div></div>
		<div className="welcome-visual"><div className="visual-orbit orbit-one" /><div className="visual-orbit orbit-two" /><div className="visual-path"><span className="path-node node-a" /><span className="path-node node-b" /><span className="path-node node-c" /><span className="path-node node-d" /><div className="path-card"><div className="path-card-head"><span className="tiny-dot" /> PROCESS TIMELINE</div><div className="path-row"><span className="path-icon mint"><CodeIcon /></span><span><b>First edits</b><small>main.cpp · 09:14</small></span><span className="path-kind">EDIT</span></div><div className="path-row"><span className="path-icon lilac"><TerminalIcon /></span><span><b>Build succeeded</b><small>exit code 0 · 09:32</small></span><span className="path-kind">BUILD</span></div><div className="path-row"><span className="path-icon amber"><CameraIcon /></span><span><b>Snapshot saved</b><small>main.cpp · 09:48</small></span><span className="path-kind">FILE</span></div><div className="path-card-foot"><span>Observed activity</span><span>Not authorship</span></div></div></div></div>
	</main>;
}

function Overview({ report, events, onOpenTimeline, onSelectIndicator }: { report: CodeTrailReport; events: StoredEvent[]; onOpenTimeline: () => void; onSelectIndicator: (indicator: ReviewIndicator) => void }): React.JSX.Element {
	const reviewed = loadReviewState(report.reportId).reviewed;
	const indicatorCount = report.indicators.length;
	return <div className="page-stack"><div className="page-heading"><div><div className="eyebrow">SUBMISSION OVERVIEW</div><h1>{report.session.assignmentTitle || 'Untitled assignment'}</h1><p>{report.session.courseName || 'Course not provided'} <span className="middle-dot">·</span> {report.session.assignmentId}</p></div><CoverageBadge status={report.coverage.status} /></div>
		<div className="identity-strip"><div className="avatar">{initials(report.session.studentIdentifier || 'ST')}</div><div><span className="strip-label">STUDENT</span><strong>{report.session.studentIdentifier || 'Identifier not provided'}</strong></div><div className="strip-separator" /><div><span className="strip-label">SUBMITTED</span><strong>{formatDate(report.session.submittedAt)}</strong></div><div className="strip-separator" /><div><span className="strip-label">SESSION ID</span><strong className="mono">{report.session.sessionId.slice(0, 8)}…</strong></div><div className="identity-spacer" /><span className="state-chip"><span className="status-dot" /> {report.session.state.toLowerCase()}</span></div>
		<div className="metric-grid">
			<MetricCard label="Edit transactions" value={report.summary.documentChangeCount} icon={<EditIcon />} tone="blue" detail={`${formatNumber(report.summary.insertionCharacters)} inserted · ${formatNumber(report.summary.deletionCharacters)} deleted`} />
			<MetricCard label="Build attempts" value={report.summary.buildAttempts} icon={<TerminalIcon />} tone="violet" detail={`${report.summary.successfulBuilds} succeeded · ${report.summary.failedBuilds} failed`} />
			<MetricCard label="Executions" value={report.summary.executionAttempts} icon={<PlayIcon />} tone="green" detail={`${report.summary.saveCount} file saves recorded`} />
			<MetricCard label="Snapshots" value={report.summary.snapshotCount} icon={<CameraIcon />} tone="amber" detail={`${report.summary.distinctFilesModified} files changed`} />
		</div>
		<div className="overview-grid"><section className="panel activity-panel"><div className="panel-heading"><div><span className="section-kicker">RECORDED PROCESS</span><h2>Activity at a glance</h2></div><button className="text-button arrow-link" onClick={onOpenTimeline}>View timeline <ArrowIcon /></button></div>
			<div className="activity-summary"><div className="activity-total"><strong>{events.length}</strong><span>recorded events</span></div><div className="activity-bars">{activityBars(report).map((bar) => <div className="activity-bar-row" key={bar.label}><span>{bar.label}</span><div className="bar-track"><div className={`bar-fill ${bar.tone}`} style={{ width: `${bar.width}%` }} /></div><b>{bar.value}</b></div>)}</div></div>
			<div className="process-meta"><div><ClockIcon /><span>Active time</span><strong>{formatDuration(report.coverage.activeDurationMs)}</strong></div><div><SaveIcon /><span>Files with snapshots</span><strong>{report.coverage.filesWithSnapshots.length}</strong></div></div>
		</section><section className="panel indicator-panel"><div className="panel-heading"><div><span className="section-kicker">HUMAN REVIEW</span><h2>Review indicators</h2></div><span className="soft-count">{indicatorCount}</span></div>
			{indicatorCount === 0 ? <div className="empty-inline"><span className="empty-check"><CheckIcon /></span><div><strong>No indicators generated</strong><p>This means no configured observation matched a review indicator. It is not a judgment of the work.</p></div></div> : <div className="indicator-list">{report.indicators.slice(0, 3).map((indicator) => <button key={indicator.indicatorId} className="indicator-row" onClick={() => onSelectIndicator(indicator)}><span className={`indicator-mark ${indicator.severity.toLowerCase()}`}>{indicator.severity === 'REVIEW' ? <AlertIcon /> : <InfoIcon />}</span><span className="indicator-copy"><strong>{humanizeCode(indicator.code)}</strong><small>{indicator.explanation}</small></span><span className="indicator-chevron"><ArrowIcon /></span></button>)}</div>}
			{indicatorCount > 3 && <button className="text-button full-link" onClick={onOpenTimeline}>See all {indicatorCount} indicators <ArrowIcon /></button>}
			<div className="review-progress"><span>{reviewed.length} of {indicatorCount} reviewed</span><div className="review-track"><div style={{ width: `${indicatorCount ? reviewed.length / indicatorCount * 100 : 0}%` }} /></div></div>
		</section></div>
		<div className="bottom-grid"><section className="panel details-panel"><div className="panel-heading"><div><span className="section-kicker">SESSION DETAILS</span><h2>Recording context</h2></div><span className="detail-icon"><BookIcon /></span></div><div className="details-list"><Detail label="AI assistance policy" value={humanizeCode(report.session.aiPolicy)} /><Detail label="Recording started" value={formatDate(report.session.startedAt)} /><Detail label="Paused duration" value={formatDuration(report.coverage.pausedDurationMs)} /><Detail label="Interruption gaps" value={`${report.coverage.interruptionCount} · ${formatDuration(report.coverage.interruptedDurationMs)}`} /></div></section>
			<section className="panel limitations-panel"><div className="panel-heading"><div><span className="section-kicker">READ WITH CARE</span><h2>Evidence limitations</h2></div><span className="detail-icon"><ShieldIcon /></span></div><p className="limitation-lead">This report describes what CodeTrail observed in this workspace.</p><ul>{report.limitations.slice(0, 2).map((limitation) => <li key={limitation}>{limitation}</li>)}</ul></section></div>
		{report.coverage.missingEvidence.length > 0 && <section className="coverage-notes"><InfoIcon /><div><strong>Coverage notes</strong>{report.coverage.missingEvidence.map((item) => <span key={item}>{item}</span>)}</div></section>}
	</div>;
}

function Timeline({ report, events, allEvents, filter, onFilter, selectedEventId, onSelectEvent, selectedIndicator, evidenceEvents, onSelectIndicator }: { report: CodeTrailReport; events: StoredEvent[]; allEvents: StoredEvent[]; filter: EventFilter; onFilter: (filter: EventFilter) => void; selectedEventId?: string; onSelectEvent: (id: string) => void; selectedIndicator?: ReviewIndicator; evidenceEvents: StoredEvent[]; onSelectIndicator: (indicator?: ReviewIndicator) => void }): React.JSX.Element {
	const [activePanelIndicator, setActivePanelIndicator] = useState<ReviewIndicator>();
	const [note, setNote] = useState(() => selectedIndicator ? loadReviewState(report.reportId).notes[selectedIndicator.indicatorId] ?? '' : '');
	const [noteDirty, setNoteDirty] = useState(false);
	const [reviewed, setReviewed] = useState<string[]>(() => loadReviewState(report.reportId).reviewed);
	const [savedMessage, setSavedMessage] = useState('');
	const indicatorsByEvent = new Map<string, ReviewIndicator[]>();
	for (const indicator of report.indicators) for (const id of indicator.evidenceEventIds) indicatorsByEvent.set(id, [...(indicatorsByEvent.get(id) ?? []), indicator]);
	const visibleEvents = events;
	const panelIndicator = activePanelIndicator ?? selectedIndicator;
	const matchingEvidence = panelIndicator ? allEvents.filter((event) => panelIndicator.evidenceEventIds.includes(event.eventId)) : evidenceEvents;
	const eventIdsForIndicator = new Set(panelIndicator?.evidenceEventIds ?? []);
	const currentReviewed = panelIndicator ? reviewed.includes(panelIndicator.indicatorId) : false;
	const currentNote = panelIndicator ? loadReviewState(report.reportId).notes[panelIndicator.indicatorId] ?? '' : '';
	const handleReview = (): void => {
		if (!panelIndicator) return;
		const next = currentReviewed ? reviewed.filter((id) => id !== panelIndicator.indicatorId) : [...reviewed, panelIndicator.indicatorId];
		setReviewed(next);
		const persisted = saveReviewState(report.reportId, { reviewed: next, notes: { ...loadReviewState(report.reportId).notes, [panelIndicator.indicatorId]: noteDirty ? note : currentNote } });
		setNoteDirty(false);
		setSavedMessage(persisted ? (currentReviewed ? 'Review reopened on this device' : 'Marked reviewed on this device') : 'Browser storage is unavailable; this review will not persist after closing the tab.');
	};
	return <div className="page-stack"><div className="page-heading"><div><div className="eyebrow">PROCESS REVIEW</div><h1>Development timeline</h1><p>{report.session.assignmentTitle} <span className="middle-dot">·</span> {allEvents.length} events in chronological order</p></div><CoverageBadge status={report.coverage.status} /></div>
		<div className="filter-row">{filters.map((item) => <button key={item.id} className={`filter-chip ${filter === item.id ? 'selected' : ''}`} onClick={() => onFilter(item.id)}>{item.label}{item.id === 'ALL' && <span>{allEvents.length}</span>}</button>)}</div>
		<div className={`timeline-layout ${panelIndicator ? 'with-review' : ''}`}><section className="panel timeline-panel"><div className="timeline-panel-head"><div><h2>Recorded events</h2><span>Oldest first · times shown in your local timezone</span></div><span className="soft-count">{visibleEvents.length}</span></div>
			{visibleEvents.length === 0 ? <div className="empty-state"><div className="empty-symbol"><SearchIcon /></div><strong>No events in this filter</strong><span>Choose another event type to continue reviewing.</span></div> : <div className="timeline-list">{visibleEvents.map((event, index) => {
				const attached = indicatorsByEvent.get(event.eventId) ?? [];
				return <div className="timeline-item" key={event.eventId}><div className="timeline-rail"><span className={`event-symbol ${eventTone(event.eventType)}`}>{eventIcon(event.eventType)}</span>{index < visibleEvents.length - 1 && <span className="rail-line" />}</div><article className={`event-card ${selectedEventId === event.eventId || eventIdsForIndicator.has(event.eventId) ? 'focused' : ''}`}>
					<div className="event-top"><button className="event-select" onClick={() => onSelectEvent(event.eventId)}>{humanizeCode(event.eventType)}</button><time>{formatClock(event.timestamp)}</time></div><div className="event-detail">{event.filePath && <span className="event-file"><FileIcon />{event.filePath}</span>}<span>{eventDescription(event)}</span></div>
					{attached.length > 0 && <div className="event-evidence">{attached.map((indicator) => <button key={indicator.indicatorId} className="evidence-pill" onClick={(click) => { click.stopPropagation(); setActivePanelIndicator(indicator); setNote(loadReviewState(report.reportId).notes[indicator.indicatorId] ?? ''); setNoteDirty(false); }}><SparkleIcon /> {humanizeCode(indicator.code)}</button>)}</div>}
				</article></div>;
			})}</div>}
			{report.indicators.length > 0 && <div className="timeline-indicators"><div className="timeline-subhead"><span className="section-kicker">REVIEW INDICATORS</span><span>{report.indicators.length}</span></div>{report.indicators.map((indicator) => <button className={`review-list-row ${panelIndicator?.indicatorId === indicator.indicatorId ? 'chosen' : ''}`} key={indicator.indicatorId} onClick={() => { setActivePanelIndicator(indicator); onSelectIndicator(indicator); setNote(loadReviewState(report.reportId).notes[indicator.indicatorId] ?? ''); setNoteDirty(false); }}><span className={`indicator-mark ${indicator.severity.toLowerCase()}`}>{indicator.severity === 'REVIEW' ? <AlertIcon /> : <InfoIcon />}</span><span><strong>{humanizeCode(indicator.code)}</strong><small>{indicator.explanation}</small></span><span className={reviewed.includes(indicator.indicatorId) ? 'reviewed-tag' : 'review-tag'}>{reviewed.includes(indicator.indicatorId) ? 'Reviewed' : 'Review'}</span></button>)}</div>}
		</section>
		{panelIndicator && <aside className="panel evidence-panel"><div className="evidence-heading"><span className={`indicator-mark ${panelIndicator.severity.toLowerCase()}`}>{panelIndicator.severity === 'REVIEW' ? <AlertIcon /> : <InfoIcon />}</span><button className="icon-button" aria-label="Close review panel" onClick={() => { setActivePanelIndicator(undefined); onSelectIndicator(undefined); }}>×</button></div><span className="section-kicker">INDICATOR DETAILS</span><h2>{humanizeCode(panelIndicator.code)}</h2><p className="evidence-explanation">{panelIndicator.explanation}</p>
			{panelIndicator.filePath && <div className="evidence-file"><FileIcon />{panelIndicator.filePath}</div>}
			<div className="evidence-block"><div className="evidence-block-title"><strong>Supporting events</strong><span>{matchingEvidence.length}</span></div>{matchingEvidence.length ? matchingEvidence.map((event) => <button className={`evidence-event ${selectedEventId === event.eventId ? 'selected' : ''}`} key={event.eventId} onClick={() => onSelectEvent(event.eventId)}><span>{humanizeCode(event.eventType)}</span><time>{formatDateTime(event.timestamp)}</time><code>{event.eventId.slice(0, 12)}</code></button>) : <p className="muted-copy">No matching event records were included.</p>}</div>
			{panelIndicator.limitations.length > 0 && <div className="limitation-callout"><ShieldIcon /><div><strong>Limitations</strong>{panelIndicator.limitations.map((limitation) => <span key={limitation}>{limitation}</span>)}</div></div>}
			<div className="review-note"><label htmlFor="review-note">Private review note <span>Saved on this device</span></label><textarea id="review-note" value={noteDirty ? note : currentNote} onChange={(event) => { setNote(event.target.value); setNoteDirty(true); }} placeholder="Add context for your review…" rows={3} /><div className="review-actions"><span role="status">{savedMessage}</span><button className={`button ${currentReviewed ? 'button-quiet' : 'button-primary'}`} onClick={handleReview}>{currentReviewed ? 'Reopen review' : 'Mark reviewed'}</button></div></div>
		</aside>}
		</div>
	</div>;
}

function Snapshots({ snapshots }: { snapshots: DocumentSnapshot[] }): React.JSX.Element {
	const files = [...new Set(snapshots.map((snapshot) => snapshot.filePath))].sort();
	const [filePath, setFilePath] = useState(files[0] ?? '');
	const versions = snapshots.filter((snapshot) => snapshot.filePath === filePath).sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
	const [selectedId, setSelectedId] = useState('');
	const [compareId, setCompareId] = useState('');
	const selectedIndex = versions.findIndex((snapshot) => snapshot.snapshotId === selectedId);
	const currentIndex = selectedIndex >= 0 ? selectedIndex : Math.max(0, versions.length - 1);
	const current = versions.find((snapshot) => snapshot.snapshotId === selectedId) ?? versions.at(-1);
	const previous = versions.find((snapshot) => snapshot.snapshotId === compareId);
	const changes = previous && current ? diffLines(previous.content, current.content) : [];
	const changedLines = changes.reduce((total, part) => total + ((part.added || part.removed) ? part.value.split('\n').filter((line, index, all) => index < all.length - 1 || line.length > 0).length : 0), 0);
	const chooseFile = (next: string): void => { setFilePath(next); setSelectedId(''); setCompareId(''); };
	return <div className="page-stack"><div className="page-heading"><div><div className="eyebrow">SOURCE HISTORY</div><h1>Snapshots</h1><p>Browse captured file versions and compare changes over time.</p></div><span className="snapshot-count"><CameraIcon /> {snapshots.length} snapshots</span></div>
		{snapshots.length === 0 ? <div className="panel empty-snapshots"><div className="empty-symbol"><CameraIcon /></div><h2>No snapshots in this report</h2><p>Snapshots appear here when CodeTrail captured supported source files during the session.</p></div> : <div className="panel snapshot-workspace"><div className="snapshot-toolbar"><label><span>FILE</span><select value={filePath} onChange={(event) => chooseFile(event.target.value)}>{files.map((file) => <option key={file}>{file}</option>)}</select></label><div className="snapshot-nav"><button className="icon-button" onClick={() => setSelectedId(versions[Math.max(0, currentIndex - 1)]?.snapshotId ?? '')} disabled={currentIndex <= 0} aria-label="Previous snapshot"><ChevronLeftIcon /></button><select aria-label="Selected snapshot" value={current?.snapshotId ?? ''} onChange={(event) => setSelectedId(event.target.value)}>{versions.map((snapshot, index) => <option value={snapshot.snapshotId} key={snapshot.snapshotId}>Version {index + 1} · {formatDateTime(snapshot.timestamp)}</option>)}</select><button className="icon-button" onClick={() => setSelectedId(versions[Math.min(versions.length - 1, currentIndex + 1)]?.snapshotId ?? '')} disabled={currentIndex >= versions.length - 1} aria-label="Next snapshot"><ChevronRightIcon /></button></div></div>
			<div className="snapshot-meta"><span><ClockIcon /> {current ? formatDateTime(current.timestamp) : 'No snapshot selected'}</span><span>Version {current?.documentVersion ?? '—'}</span><span>{current ? formatNumber(current.contentLength) : 0} bytes</span><span className="hash-label">SHA-256 <code>{current?.contentHash.slice(0, 16) ?? '—'}…</code></span></div>
			<div className="compare-toolbar"><div><strong>Compare versions</strong><span>Choose a baseline to see added and removed lines.</span></div><select aria-label="Compare with snapshot" value={compareId} onChange={(event) => setCompareId(event.target.value)}><option value="">No comparison</option>{versions.filter((snapshot) => snapshot.snapshotId !== current?.snapshotId).map((snapshot) => <option key={snapshot.snapshotId} value={snapshot.snapshotId}>Version {versions.findIndex((version) => version.snapshotId === snapshot.snapshotId) + 1} · {formatDateTime(snapshot.timestamp)}</option>)}</select></div>
			<div className="code-window"><div className="code-window-top"><span><i /><i /><i /></span><strong>{filePath}</strong><span>{previous && current ? `${changedLines} changed lines` : 'SOURCE SNAPSHOT'}</span></div><div className="code-scroll">{current ? previous ? <DiffView changes={changes} /> : <pre>{current.content}</pre> : <div className="empty-state">Choose a snapshot version.</div>}</div></div>
			{current && <div className="snapshot-footnote"><InfoIcon /><span>Snapshots are point-in-time copies. They do not show every keystroke or prove who authored the code.</span></div>}
		</div>}
	</div>;
}

function DiffView({ changes }: { changes: ReturnType<typeof diffLines> }): React.JSX.Element {
	let line = 1;
	return <pre>{changes.map((part, index) => {
		const lines = part.value.split('\n');
		if (lines.at(-1) === '') lines.pop();
		const start = line;
		if (!part.added && !part.removed) line += lines.length;
		return lines.map((text, lineIndex) => <span className={`diff-line ${part.added ? 'added' : part.removed ? 'removed' : ''}`} key={`${index}-${lineIndex}`}><span className="line-number">{part.added ? '+' : part.removed ? '−' : start + lineIndex}</span>{text || ' '}</span>);
	})}</pre>;
}

function MetricCard({ label, value, icon, tone, detail }: { label: string; value: number; icon: React.ReactNode; tone: string; detail: string }): React.JSX.Element {
	return <div className="metric-card"><div className={`metric-icon ${tone}`}>{icon}</div><span>{label}</span><strong>{formatNumber(value)}</strong><small>{detail}</small></div>;
}

function CoverageBadge({ status }: { status: string }): React.JSX.Element {
	const kind = status.toLowerCase();
	return <span className={`coverage-badge ${kind}`}><span />{humanizeCode(status)} coverage</span>;
}

function Detail({ label, value }: { label: string; value: string }): React.JSX.Element { return <div className="detail-row"><span>{label}</span><strong>{value}</strong></div>; }

function activityBars(report: CodeTrailReport): Array<{ label: string; value: number; width: number; tone: string }> {
	const values = [
		{ label: 'Edits', value: report.summary.documentChangeCount, tone: 'blue' },
		{ label: 'Saves', value: report.summary.saveCount, tone: 'teal' },
		{ label: 'Builds', value: report.summary.buildAttempts, tone: 'violet' },
		{ label: 'Snapshots', value: report.summary.snapshotCount, tone: 'amber' },
	];
	const max = Math.max(...values.map((item) => item.value), 1);
	return values.map((item) => ({ ...item, width: item.value === 0 ? 0 : Math.max(5, item.value / max * 100) }));
}

function matchesFilter(event: StoredEvent, filter: EventFilter, indicators: ReviewIndicator[]): boolean {
	if (filter === 'ALL') return true;
	if (filter === 'EDITS') return event.eventType === 'DOCUMENT_CHANGED';
	if (filter === 'SAVES') return event.eventType === 'DOCUMENT_SAVED';
	if (filter === 'BUILDS') return event.eventType.startsWith('BUILD_');
	if (filter === 'RUNS') return event.eventType.startsWith('RUN_');
	if (filter === 'SNAPSHOTS') return event.eventType === 'SNAPSHOT_CREATED';
	return indicators.some((indicator) => indicator.evidenceEventIds.includes(event.eventId));
}

function eventDescription(event: StoredEvent): string {
	const meta = event.metadata;
	switch (event.eventType) {
		case 'DOCUMENT_CHANGED': return `${numberMeta(meta, 'insertedCharacters')} chars added · ${numberMeta(meta, 'deletedCharacters')} removed${meta.reason === 'undo' || meta.reason === 'redo' ? ` · ${meta.reason}` : ''}`;
		case 'DOCUMENT_SAVED': return `Document version ${numberMeta(meta, 'documentVersion')} saved`;
		case 'SNAPSHOT_CREATED': return `Snapshot ${String(meta.snapshotId ?? '').slice(0, 8)} · ${numberMeta(meta, 'contentLength')} bytes`;
		case 'BUILD_STARTED': return `Build started · ${String(meta.operationId ?? '').slice(0, 8)}`;
		case 'BUILD_FINISHED': return `${meta.succeeded === true ? 'Build succeeded' : 'Build failed'} · exit ${meta.exitCode ?? 'unknown'} · ${formatDuration(numberMeta(meta, 'durationMs'))}`;
		case 'RUN_STARTED': return `Program started · ${String(meta.operationId ?? '').slice(0, 8)}`;
		case 'RUN_FINISHED': return `${meta.succeeded === true ? 'Program finished' : 'Program exited with an error'} · exit ${meta.exitCode ?? 'unknown'} · ${formatDuration(numberMeta(meta, 'durationMs'))}`;
		case 'TRACKING_GAP': return `Recording gap · ${formatDuration(numberMeta(meta, 'durationMs'))}`;
		default: return event.source.replace(/_/g, ' ').toLowerCase();
	}
}

function eventTone(type: string): string { return type.startsWith('BUILD') ? 'violet' : type.startsWith('RUN') ? 'green' : type === 'TRACKING_GAP' ? 'rose' : type === 'SNAPSHOT_CREATED' ? 'amber' : type === 'DOCUMENT_SAVED' ? 'teal' : 'blue'; }
function eventIcon(type: string): React.ReactNode { return type.startsWith('BUILD') ? <TerminalIcon /> : type.startsWith('RUN') ? <PlayIcon /> : type === 'SNAPSHOT_CREATED' ? <CameraIcon /> : type === 'DOCUMENT_SAVED' ? <SaveIcon /> : type === 'TRACKING_GAP' ? <AlertIcon /> : <EditIcon />; }
function humanizeCode(value: string): string { return value.toLowerCase().split(/[_\s]+/).filter(Boolean).map((word) => word[0].toUpperCase() + word.slice(1)).join(' '); }
function numberMeta(metadata: Record<string, unknown>, key: string): number { const value = metadata[key]; return typeof value === 'number' && Number.isFinite(value) ? value : 0; }
function formatNumber(value: number): string { return new Intl.NumberFormat().format(value); }
function formatDuration(ms: number): string { const seconds = Math.max(0, Math.floor(ms / 1000)); const hours = Math.floor(seconds / 3600); const minutes = Math.floor(seconds % 3600 / 60); return hours ? `${hours}h ${minutes}m` : minutes ? `${minutes}m ${seconds % 60}s` : `${seconds}s`; }
function formatDate(value?: string): string { return value ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : 'Not submitted'; }
function formatDateTime(value: string): string { return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)); }
function formatClock(value: string): string { return new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date(value)); }
function initials(value: string): string { return value.split(/\s+|@/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || 'ST'; }
function loadReviewState(reportId: string): { reviewed: string[]; notes: Record<string, string> } { try { const raw = localStorage.getItem(`codetrail-review:${reportId}`); if (!raw) return { reviewed: [], notes: {} }; const parsed: unknown = JSON.parse(raw); if (typeof parsed === 'object' && parsed !== null) { const state = parsed as { reviewed?: unknown; notes?: unknown }; const notes = typeof state.notes === 'object' && state.notes !== null ? Object.fromEntries(Object.entries(state.notes).filter((entry): entry is [string, string] => typeof entry[1] === 'string')) : {}; return { reviewed: Array.isArray(state.reviewed) ? state.reviewed.filter((id): id is string => typeof id === 'string') : [], notes }; } } catch { /* Browser storage may be disabled; the report remains viewable. */ } return { reviewed: [], notes: {} }; }
function saveReviewState(reportId: string, value: { reviewed: string[]; notes: Record<string, string> }): boolean { try { localStorage.setItem(`codetrail-review:${reportId}`, JSON.stringify(value)); return true; } catch { /* Keep this review available for the current tab. */ return false; } }

function RouteIcon(): React.JSX.Element { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5h.01M19 19h.01M5 5c0 7 14 7 14 14M5 19c0-4 3-6 7-7" /><circle cx="5" cy="5" r="2.5" /><circle cx="19" cy="19" r="2.5" /></svg>; }
function UploadIcon(): React.JSX.Element { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5M4 15.5v3A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5v-3" /></svg>; }
function GridIcon(): React.JSX.Element { return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="13.5" width="7" height="7" rx="1.5" /></svg>; }
function TimelineIcon(): React.JSX.Element { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h2m4 0h10M4 12h7m4 0h5M4 18h3m4 0h9" /><circle cx="8" cy="6" r="2" /><circle cx="13" cy="12" r="2" /><circle cx="9" cy="18" r="2" /></svg>; }
function CodeIcon(): React.JSX.Element { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8.5 7-5 5 5 5m7-10 5 5-5 5m-2.5-13-2 16" /></svg>; }
function FileIcon(): React.JSX.Element { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3.75h8l4 4v12.5H6zM14 4v4h4M9 13h6m-6 3h6" /></svg>; }
function EditIcon(): React.JSX.Element { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 16.5-.8 4.3 4.3-.8L19 8.5 15.5 5 4 16.5ZM13.5 7l3.5 3.5" /></svg>; }
function TerminalIcon(): React.JSX.Element { return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="m7 9 3 3-3 3m6 0h4" /></svg>; }
function CameraIcon(): React.JSX.Element { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h3l1.5-2h7L17 7h3v12H4z" /><circle cx="12" cy="13" r="3.5" /></svg>; }
function PlayIcon(): React.JSX.Element { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.8v14.4L19 12 7 4.8Z" /></svg>; }
function SaveIcon(): React.JSX.Element { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3.5h12l3.5 3.5v13.5H4V3.5zM8 3.5v6h8v-6m-8 17v-7h8v7" /></svg>; }
function ClockIcon(): React.JSX.Element { return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" /><path d="M12 7v5l3.5 2" /></svg>; }
function LockIcon(): React.JSX.Element { return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="10" rx="2" /><path d="M8 10V7a4 4 0 1 1 8 0v3m-4 4v2" /></svg>; }
function AlertIcon(): React.JSX.Element { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 9 16H3L12 3Z" /><path d="M12 9v4m0 3h.01" /></svg>; }
function InfoIcon(): React.JSX.Element { return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5m0-8h.01" /></svg>; }
function CheckIcon(): React.JSX.Element { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7" /></svg>; }
function ArrowIcon(): React.JSX.Element { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6" /></svg>; }
function BookIcon(): React.JSX.Element { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5v-16Zm0 0v16M8 7h8m-8 4h8" /></svg>; }
function ShieldIcon(): React.JSX.Element { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 20 6v5.5c0 4.4-3 7.7-8 9.5-5-1.8-8-5.1-8-9.5V6l8-3Z" /><path d="M9 12h6" /></svg>; }
function SearchIcon(): React.JSX.Element { return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 5 5" /></svg>; }
function SparkleIcon(): React.JSX.Element { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 1.5 6.5L20 12l-6.5 1.5L12 20l-1.5-6.5L4 12l6.5-2.5L12 3Zm7 12 .7 2.3L22 18l-2.3.7L19 21l-.7-2.3L16 18l2.3-.7L19 15Z" /></svg>; }
function ChevronLeftIcon(): React.JSX.Element { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14.5 5-7 7 7 7" /></svg>; }
function ChevronRightIcon(): React.JSX.Element { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9.5 5 7 7-7 7" /></svg>; }
