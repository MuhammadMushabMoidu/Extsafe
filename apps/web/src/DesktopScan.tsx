import { useEffect, useRef, useState } from "react";
import { Download, MonitorDown, X } from "lucide-react";
import { downloadJson, type Report } from "@extsafe/report";
import { readPackage } from "./file-transfer";
import { ReportView } from "./ReportView";
import { scanInWorker } from "./worker-scan";
import { groupOrder, guidanceFor, reviewGroups, type ReviewGroup } from "./review-guidance";

interface ExtensionCopy { index: number; browser: string; profile: string; id: string; fileName: string }
interface BrowserCoverage { browser: string; profiles: number; packages: number; unreadable?: boolean }
interface Inventory { entries: ExtensionCopy[]; browsers?: BrowserCoverage[]; limited: boolean }
type Result = { entry: ExtensionCopy; report?: Report };

export function desktopAccessKey() {
  if (location.hostname !== "127.0.0.1") return "";
  const match = /^#desktop\/([a-f0-9]{64})$/.exec(location.hash);
  if (match) {
    try { sessionStorage.setItem("extsafe.desktop", match[1]); } catch { /* Keep the key in this page. */ }
    history.replaceState(null, "", "#desktop");
    return match[1];
  }
  try { return sessionStorage.getItem("extsafe.desktop") ?? ""; } catch { return ""; }
}

export function DesktopScan({ accessKey }: { accessKey: string }) {
  const [results, setResults] = useState<Result[]>([]);
  const [current, setCurrent] = useState("Looking for extension files");
  const [total, setTotal] = useState<number>();
  const [browsers, setBrowsers] = useState<BrowserCoverage[]>([]);
  const [complete, setComplete] = useState(false);
  const [limited, setLimited] = useState(false);
  const [message, setMessage] = useState("");
  const [selected, setSelected] = useState<Report>();
  const [filter, setFilter] = useState<ReviewGroup | "all">();
  const [closed, setClosed] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const reportHeading = useRef<HTMLHeadingElement>(null);
  const lastReportIndex = useRef<number | null>(null);
  const listHeading = useRef<HTMLHeadingElement>(null);
  const listScroll = useRef(0);

  useEffect(() => {
    if (selected) reportHeading.current?.focus({ preventScroll: true });
  }, [selected]);

  useEffect(() => {
    const abort = new AbortController();
    controller.current = abort;
    const options: RequestInit = { signal: abort.signal, headers: { Authorization: `Bearer ${accessKey}` }, cache: "no-store" };
    let active = true;
    async function run() {
      try {
        const response = await fetch("/__extsafe/session", options);
        if (!response.ok) throw new Error("Extsafe couldn’t connect to the desktop tool. Open the tool again to start a new scan.");
        const inventory: Inventory = await response.json();
        if (!Array.isArray(inventory.entries)) throw new Error("Open the desktop tool to start a new scan.");
        setTotal(inventory.entries.length);
        setBrowsers(inventory.browsers ?? []);
        setLimited(inventory.limited);
        for (const entry of inventory.entries) {
          abort.signal.throwIfAborted();
          setCurrent(`${entry.browser} · ${entry.profile}`);
          let result: Result;
          try {
            const packageResponse = await fetch(`/__extsafe/package/${entry.index}`, options);
            if (!packageResponse.ok) throw new Error(await packageResponse.text());
            const manifestOnly = packageResponse.headers.get("Content-Type") === "application/json";
            const report = await scanInWorker(await readPackage(packageResponse, manifestOnly ? "manifest.json" : entry.fileName), abort.signal);
            report.browser = entry.browser;
            report.id ??= entry.id;
            report.notes.push(`Local ${entry.profile} profile. This scan checks a package found on disk. The browser may retain disabled or older copies.`);
            if (manifestOnly) report.notes.push("The tool could read the manifest but could not package the full extension within scan limits.");
            else if (entry.fileName.endsWith(".zip")) report.notes.push("SHA-256 identifies the ZIP snapshot created for this scan.");
            result = { entry, report };
          } catch {
            if (abort.signal.aborted) break;
            result = { entry };
          }
          if (active) setResults((previous) => [...previous, result]);
        }
      } catch (error) {
        if (active && !abort.signal.aborted) setMessage(error instanceof Error ? error.message : "The desktop scan could not start.");
      } finally {
        if (active) setComplete(true);
      }
    }
    void run();
    return () => { active = false; abort.abort(); };
  }, [accessKey]);

  async function finish() {
    controller.current?.abort();
    try {
      const response = await fetch("/__extsafe/stop", { method: "POST", headers: { Authorization: `Bearer ${accessKey}` } });
      if (!response.ok) throw new Error("Close the tool’s terminal window to end the session.");
      setClosed(true);
      setMessage("Desktop tool closed. You can still export the reports on this page.");
    } catch {
      setMessage("Close the tool’s terminal window to end the session.");
    }
  }

  const reports = results.flatMap(({ report }) => report ? [report] : []);
  const counts: Record<ReviewGroup, number> = { first: 0, access: 0, clear: 0, incomplete: 0 };
  const indexed = results.map((result) => {
    const guidance = result.report && guidanceFor(result.report);
    const group = guidance?.group ?? "incomplete";
    counts[group]++;
    return { ...result, guidance, group };
  });
  const firstGroup = groupOrder.find((group) => counts[group] > 0) ?? "all";
  const selectedGroup = filter ?? firstGroup;
  const visible = indexed.filter(({ group }) => selectedGroup === "all" || group === selectedGroup)
    .sort((a, b) => groupOrder.indexOf(a.group) - groupOrder.indexOf(b.group) ||
      (a.report?.name ?? a.entry.id).localeCompare(b.report?.name ?? b.entry.id));
  const partial = indexed.filter(({ guidance }) => guidance?.limited && guidance.group === "first").length;

  if (selected) return <ReportView report={selected} heading={reportHeading} sample={false} history={[]}
    onNew={() => {
      setSelected(undefined);
      requestAnimationFrame(() => {
        const button = listHeading.current?.parentElement?.querySelector<HTMLButtonElement>(`button[data-index="${lastReportIndex.current}"]`);
        (button ?? listHeading.current)?.focus({ preventScroll: true });
        window.scrollTo(0, listScroll.current);
      });
    }} backLabel="Back to scan results" notice="" />;

  return (
    <section className="desktop-page reveal">
      <div className="page-heading">
        <div className="eyebrow"><MonitorDown size={17} aria-hidden="true" /> Desktop scan</div>
        <h1>Your extension scan.</h1>
        <p className="lede">See which extensions to look at first and what access to check.</p>
      </div>
      <div className={`desktop-layout${complete && results.length > 0 ? " is-ready" : ""}`}>
        <aside className="panel result-panel desktop-status" aria-label="Scan overview">
          <h2>{complete ? "Scan results" : "Scanning this computer"}</h2>
          <p className="panel-subtitle" role="status">{complete ? `${reports.length} scanned · ${results.length - reports.length} skipped` : current}</p>
          {!complete && <progress aria-label="Desktop scan progress" value={total ? results.length : undefined} max={total || 1} />}
          {complete && !message && results.length > 0 && <p className="desktop-summary">{counts.first > 0
            ? `Start with ${counts.first === 1 ? "the extension" : `the ${counts.first} extensions`} marked Review first. Each result explains the main reason.`
            : counts.access > 0 ? "Start with Check access to see which permissions you may want to review."
              : counts.incomplete > 0 ? "Start with Not fully checked to see what Extsafe missed."
                : "The checks found no major concerns in the extension files Extsafe read."}</p>}
          {limited && <p className="notice">The scan reached its file or profile limit. Some extension copies may be missing.</p>}
          {message && <p className="notice" role="status">{message}</p>}
          {complete && <details className="more-details">
            <summary>{browsers.length ? `Browsers detected (${browsers.length})` : "Browser coverage"}</summary>
            {browsers.length > 0 ? <ul className="everyday-permissions">
              {browsers.map((browser) => <li key={browser.browser}><strong>{browser.browser}</strong>
                <p>{browser.profiles} {browser.profiles === 1 ? "profile" : "profiles"} · {browser.packages} extension {browser.packages === 1 ? "file queued" : "files queued"}{browser.unreadable ? " · Some folders could not be read" : ""}</p></li>)}
            </ul> : <p>No readable browser profiles were reported.</p>}
            <p className="panel-subtitle">Coverage depends on which profile folders and extension files are accessible. Safari packages can be checked with the web scanner.</p>
          </details>}
          <div className="desktop-actions">
            {!complete && <button className="button secondary" onClick={() => { controller.current?.abort(); setMessage("Scan canceled."); }}><X size={16} aria-hidden="true" /> Cancel scan</button>}
            {reports.length > 0 && <button className="button secondary" onClick={() => downloadJson(reports, "extsafe-desktop-reports.json")}><Download size={16} aria-hidden="true" /> Export results</button>}
            {complete && !closed && <button className="button secondary" onClick={() => void finish()}>Finish and close tool</button>}
          </div>
        </aside>
        {complete && total === 0 && <p className="notice">No extension files were found in the standard profiles on this computer.</p>}
        {complete && results.length > 0 && <section className="desktop-results" aria-labelledby="desktop-results-heading">
          <h2 id="desktop-results-heading" ref={listHeading} tabIndex={-1}>Extensions</h2>
          <div className="review-filters" role="group" aria-label="Filter extensions">
            {(["all", ...groupOrder] as const).map((group) => (
              <button key={group} className="review-filter" aria-pressed={selectedGroup === group} onClick={() => setFilter(group)}>
                {group === "all" ? "All" : reviewGroups[group].label} <span>{group === "all" ? results.length : counts[group]}</span>
              </button>
            ))}
          </div>
          <p className="group-help" role="status">{selectedGroup === "all" ? "Listed in review order." : reviewGroups[selectedGroup].help}</p>
          {partial > 0 && (selectedGroup === "all" || selectedGroup === "first" || selectedGroup === "incomplete") &&
            <p className="group-help">{partial === 1 ? "One extension in Review first was" : `${partial} extensions in Review first were`} only partly scanned.</p>}
          {visible.length ? <ul className="report-list desktop-list panel">
            {visible.map(({ entry, report, guidance, group }) => (
              <li key={entry.index}>
                <div className="list-desc">
                  <div className="desktop-item-title"><strong>{report?.name ?? "Unreadable extension file"}</strong>
                    <span className={`review-badge is-${group}`}>{reviewGroups[group].label}</span></div>
                  <span>{entry.browser} · {entry.profile}{guidance?.limited && group !== "incomplete" ? " · Partly checked" : ""}</span>
                  <p>{guidance?.summary ?? "Extsafe could not read this extension file. Run the desktop tool again if it was updating."}</p>
                  {!report && <details className="unreadable-details"><summary>Show extension ID</summary><code>{entry.id}</code></details>}
                </div>
                {report && <button className="text-link"
                  data-index={entry.index}
                  onClick={() => { lastReportIndex.current = entry.index; listScroll.current = window.scrollY; setSelected(report); window.scrollTo(0, 0); }}
                  aria-label={`Open ${report.name}`}>Open report</button>}
              </li>
            ))}
          </ul> : <p className="quiet">No extensions in this group.</p>}
        </section>}
      </div>
    </section>
  );
}
