import { useEffect, useRef, useState, type DragEvent } from "react";
import { Archive, BookOpen, Clock3, FileCode, FileSearch, FolderOpen, Link2, LockKeyhole, RefreshCw, TriangleAlert, Upload, X } from "lucide-react";
import { accessLabels, isRecord, type Report } from "@extsafe/report";
import type { ScanProgress } from "@extsafe/scanner";
import { ReportView, ReportList, reportId } from "./ReportView";
import { sampleFile } from "./sample";
import { DesktopDownload, DesktopInstructions, PackageHelp, StoreCheck } from "./GettingStarted";
import { DesktopScan, desktopAccessKey } from "./DesktopScan";
import { scanInWorker } from "./worker-scan";

type View = "scan" | "history" | "methodology" | "tool" | "desktop";
type ScanMethod = "link" | "file";
const HISTORY_KEY = "extsafe.reports.v1";
const INITIAL_PROGRESS: ScanProgress = { phase: "Reading package", done: 0, total: 0 };

function getView(): View {
  if (location.hash === "#history") return "history";
  if (location.hash === "#methodology") return "methodology";
  if (location.hash === "#tool") return "tool";
  if (location.hash === "#desktop") return "desktop";
  return "scan";
}

function readHistory(): Report[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? "[]");
    if (!Array.isArray(value)) return [];
    return value.filter((entry): entry is Report => {
      if (!isRecord(entry) || entry.schemaVersion !== 1 || typeof entry.name !== "string" ||
          typeof entry.version !== "string" || typeof entry.scannedAt !== "string" ||
          !isRecord(entry.access) || !isRecord(entry.files) || !Array.isArray(entry.findings) ||
          !Array.isArray(entry.notes) || !entry.notes.every((note) => typeof note === "string")) return false;
      const access = entry.access;
      return Object.keys(accessLabels).every((key) => Array.isArray(access[key]) && access[key].every((item) => typeof item === "string")) &&
        entry.findings.every((finding) => isRecord(finding) && typeof finding.id === "string" &&
          typeof finding.title === "string" && typeof finding.summary === "string" &&
          typeof finding.nextStep === "string" && Array.isArray(finding.evidence) &&
          finding.evidence.every((evidence) => isRecord(evidence) && typeof evidence.path === "string" && typeof evidence.detail === "string"));
    }).slice(0, 12);
  } catch {
    return [];
  }
}

function Methodology() {
  return (
    <section className="page-narrow reveal">
      <div className="eyebrow"><BookOpen size={16} aria-hidden="true" /> SCAN METHODOLOGY</div>
      <h1>Understand your report.</h1>
      <p className="lede">Extsafe helps you review what an extension asks for and what its package contains.</p>
      <div className="method-list panel">
        <section><h2>How to read the results</h2><p>Start with Review first for permissions that can change important browser settings or when the scan found several concerns together. Check access explains other capabilities to consider. Wide site access alone can make sense for tools that work across websites. Not fully checked shows where the scan had gaps. A scan can help you decide what to review, and some behavior will only appear while an extension is running.</p></section>
        <section><h2>What a file scan covers</h2><p>Extsafe checks Manifest V2 and V3 permissions, website patterns, and supported JavaScript. It reads files as data. Static coverage excludes live behavior, publisher verification, and code loaded at runtime. Each report lists missing or skipped material.</p></section>
        <section><h2>Website, desktop tool, and companion</h2><p>The website scans selected files and can retrieve packages from Mozilla when you check a Firefox Add-ons link. The desktop tool reads extension files from standard browser profiles. The optional browser companion uses the active profile’s browser inventory API.</p></section>
        <section><h2>Where your data stays</h2><p>Package analysis uses an isolated worker on this device. Checking a Firefox link sends a request for that public listing and package to Mozilla. Local scans and desktop reports stay on your computer. You can export a report to a file or delete saved reports from History.</p></section>
      </div>
    </section>
  );
}

export default function App() {
  const [desktopKey] = useState(desktopAccessKey);
  const [view, setView] = useState<View>(getView);
  const [method, setMethod] = useState<ScanMethod>("link");
  const [report, setReport] = useState<Report>();
  const [history, setHistory] = useState<Report[]>(readHistory);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [progress, setProgress] = useState<ScanProgress>();
  const [fileName, setFileName] = useState("");
  const [isSample, setIsSample] = useState(false);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const chooseFile = useRef<HTMLButtonElement>(null);
  const storeMethod = useRef<HTMLButtonElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const main = useRef<HTMLElement>(null);
  const scanController = useRef<AbortController | null>(null);
  const dragDepth = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const scanning = Boolean(progress);

  useEffect(() => {
    function navigate() {
      setView(getView());
      setNotice("");
      window.scrollTo(0, 0);
    }
    window.addEventListener("hashchange", navigate);
    return () => {
      window.removeEventListener("hashchange", navigate);
      scanController.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (view === "scan" && report) {
      window.scrollTo(0, 0);
      heading.current?.focus({ preventScroll: true });
    }
  }, [report, view]);

  useEffect(() => {
    if (view === "scan" && scanning) cancelButton.current?.focus({ preventScroll: true });
  }, [scanning, view]);

  function stopWorker() {
    scanController.current?.abort();
    scanController.current = null;
    setProgress(undefined);
  }

  async function startScan(file: File, sample = false) {
    stopWorker();
    setReport(undefined);
    setError("");
    setNotice("");
    setFileName(file.name);
    setIsSample(sample);
    setProgress(INITIAL_PROGRESS);
    if (view !== "scan") location.hash = "scan";
    const controller = new AbortController();
    scanController.current = controller;
    try {
      const result = await scanInWorker(file, controller.signal, setProgress);
      if (scanController.current === controller) setReport(result);
    } catch (failure) {
      if (scanController.current === controller) setError(failure instanceof Error ? failure.message : "The package could not be scanned.");
    } finally {
      if (scanController.current === controller) {
        scanController.current = null;
        setProgress(undefined);
      }
    }
  }

  function cancelScan() {
    stopWorker();
    setNotice("Scan canceled.");
    requestAnimationFrame(() => (method === "file" ? chooseFile.current : storeMethod.current)?.focus());
  }

  function selectFiles(files: FileList | null) {
    if (files?.length === 1) startScan(files[0]);
    else if (files?.length) setError("Choose one extension package at a time.");
  }

  function dropFile(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    selectFiles(event.dataTransfer.files);
  }

  function saveHistory(list: Report[], feedback: string) {
    try {
      if (list.length) localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
      else localStorage.removeItem(HISTORY_KEY);
      setHistory(list);
      setNotice(feedback);
    } catch {
      setNotice("This browser could not update local history. You can still export the report.");
    }
  }

  function openReport(item: Report) {
    stopWorker();
    setReport(item);
    setError("");
    setIsSample(item.fileName === "tab-notes-sample.zip" && item.name === "Tab Notes");
    location.hash = "scan";
  }

  function newScan() {
    setReport(undefined);
    setIsSample(false);
    setNotice("");
    window.scrollTo(0, 0);
  }

  return (
    <div className="app">
      <a className="skip" href="#main-content" onClick={(event) => { event.preventDefault(); main.current?.focus(); }}>Skip to content</a>
      <header className="topbar">
        <div className="shell header-inner">
          <a className="brand" href={desktopKey ? "#desktop" : "#scan"} onClick={newScan}>Extsafe<span className="brand-period">.</span></a>
          <nav aria-label="Main navigation">
            {desktopKey ? <a href="#desktop" aria-current={view === "desktop" ? "page" : undefined}>Desktop scan</a> : <>
              <a href="#scan" aria-current={view === "scan" ? "page" : undefined} onClick={newScan}>Scanner</a>
              <a href="#tool" aria-current={view === "tool" ? "page" : undefined}>Desktop tool</a>
              <a href="#history" aria-current={view === "history" ? "page" : undefined}>History</a>
            </>}
            <a href="#methodology" aria-current={view === "methodology" ? "page" : undefined}>Methodology</a>
          </nav>
          <span className="privacy-status">Local scan</span>
        </div>
      </header>
      <main className="shell main" id="main-content" ref={main} tabIndex={-1}>
        <div className="sr-only" role="status">{notice}</div>
        {view === "scan" && report && (
          <ReportView key={reportId(report)} report={report} heading={heading} sample={isSample} history={history}
            onNew={newScan}
            onSave={() => saveHistory([report, ...history.filter((item) => reportId(item) !== reportId(report))].slice(0, 12), "Report saved on this device.")}
            notice={notice} />
        )}
        {view === "scan" && !report && (
          <section className="scanner-workspace reveal">
            <div className="scanner-intro">
              <div>
                <h1>Know what you’re installing.</h1>
                <p className="lede">Check one extension before installing it, or review the extensions already on your computer.</p>
              </div>
              <button className="button secondary sample-action" disabled={scanning} onClick={() => void startScan(sampleFile(), true)}>
                <FileCode size={17} aria-hidden="true" /> Try a sample
              </button>
            </div>
            <div className="scan-grid">
              <section className="scan-panel panel" aria-labelledby="scan-heading">
                <div className="workspace-heading">
                  <span className="section-icon"><FileSearch size={23} strokeWidth={1.7} aria-hidden="true" /></span>
                  <h2 id="scan-heading">Check one extension</h2>
                </div>
                <div className="segmented scan-method" role="group" aria-label="Scan method">
                  <button ref={storeMethod} type="button" disabled={scanning} aria-pressed={method === "link"}
                    onClick={() => { setMethod("link"); setError(""); }}><Link2 size={17} aria-hidden="true" /> Store link</button>
                  <button type="button" disabled={scanning} aria-pressed={method === "file"}
                    onClick={() => { setMethod("file"); setError(""); }}><FolderOpen size={17} aria-hidden="true" /> Extension file</button>
                </div>
                <div className="scan-stage">
                  <div hidden={method !== "link" || scanning} className="link-stage">
                    <StoreCheck active={method === "link"} scanning={scanning} onScan={(file) => void startScan(file)} />
                  </div>
                  <div hidden={method !== "file" || scanning} className="file-stage">
                    <div className={`dropzone${dragging ? " is-dragging" : ""}`}
                      onDragEnter={(event) => { event.preventDefault(); dragDepth.current++; setDragging(true); }}
                      onDragOver={(event) => event.preventDefault()}
                      onDragLeave={(event) => { event.preventDefault(); dragDepth.current = Math.max(0, dragDepth.current - 1); if (dragDepth.current === 0) setDragging(false); }}
                      onDrop={dropFile}>
                      <input ref={input} type="file" className="sr-only" aria-label="Extension file"
                        accept=".crx,.xpi,.zip,.json" tabIndex={-1}
                        onChange={(event) => { selectFiles(event.currentTarget.files); event.currentTarget.value = ""; }} />
                      <span className="upload-icon"><Upload size={21} strokeWidth={1.8} aria-hidden="true" /></span>
                      <strong>Drop an extension file here</strong>
                      <span className="file-types">CRX3, XPI, ZIP, or manifest.json · Up to 20 MiB</span>
                      <button ref={chooseFile} className="button primary" onClick={() => input.current?.click()}><FolderOpen size={18} aria-hidden="true" /> Choose file</button>
                    </div>
                    <PackageHelp />
                  </div>
                  {progress && <div className="scan-in-progress">
                    <span className="upload-icon"><RefreshCw className="spin" size={24} aria-hidden="true" /></span>
                    <strong role="status">{progress.phase}</strong>
                    <span className="file-name">{fileName}</span>
                    <progress aria-label="Scan progress" value={progress.total ? progress.done : undefined} max={progress.total || 1} />
                    <button ref={cancelButton} className="button secondary" onClick={cancelScan}><X size={16} aria-hidden="true" /> Cancel scan</button>
                  </div>}
                  {error && <div className="error" role="alert"><TriangleAlert size={18} aria-hidden="true" />{error}</div>}
                </div>
                <p className="scan-privacy"><LockKeyhole size={16} aria-hidden="true" /> Analysis runs on this device.</p>
              </section>
              <DesktopDownload compact />
            </div>
            <section className="recent" aria-labelledby="recent-heading">
              <div className="section-heading"><h2 id="recent-heading">Saved reports</h2><a className="text-link" href="#history">View history</a></div>
              {history.length ? <ReportList items={history.slice(0, 3)} onOpen={openReport} /> : (
                <div className="empty panel"><span className="empty-icon"><Archive size={18} aria-hidden="true" /></span><div><strong>No saved reports</strong><p>Run a scan and save its report to see it here.</p></div></div>
              )}
            </section>
          </section>
        )}
        {view === "history" && (
          <section className="page-narrow reveal">
            <div className="eyebrow"><Clock3 size={16} aria-hidden="true" /> LOCAL HISTORY</div>
            <h1>Saved reports.</h1>
            <p className="lede">Open an earlier report or scan a new version to compare permissions.</p>
            {notice && <p className="notice">{notice}</p>}
            {history.length ? <ReportList items={history} onOpen={openReport}
              onRemove={(item) => saveHistory(history.filter((entry) => reportId(entry) !== reportId(item)), "Report removed from this device.")} />
              : <div className="empty panel"><span className="empty-icon"><Archive size={18} aria-hidden="true" /></span><div><strong>No saved reports</strong><p>Save a report after scanning to keep it here.</p></div><a className="button secondary" href="#scan">Open scanner</a></div>}
          </section>
        )}
        {view === "methodology" && <Methodology />}
        {view === "tool" && <DesktopInstructions />}
        {view === "desktop" && (desktopKey ? <DesktopScan accessKey={desktopKey} /> : <DesktopInstructions />)}
      </main>
      <footer className="footer">
        <div className="shell footer-inner">
          <a href="https://github.com/MuhammadMushabMoidu" target="_blank" rel="noopener noreferrer">Developed by Muhammad Mushab Moidu</a>
          <a href="#methodology">Privacy and scan coverage</a>
        </div>
      </footer>
    </div>
  );
}
