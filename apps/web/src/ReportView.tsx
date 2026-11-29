import { useState, type Ref } from "react";
import { Archive, Bookmark, Braces, ChevronDown, Clock3, Download, FileSearch, GitCompare, Plus, Trash2 } from "lucide-react";
import { accessLabels, compareAccess, downloadJson, sameExtension, type AccessKey, type Finding, type Report } from "@extsafe/report";
import { commonPermissions, findingExplanation, findingTitle, guidanceFor, reviewGroups } from "./review-guidance";

export const reportId = (report: Report) => report.digest ?? `${report.id ?? report.name}:${report.version}:${report.scannedAt}`;

function FindingDetails({ finding }: { finding: Finding }) {
  const title = findingTitle(finding);
  return (
    <li className="finding-explanation">
      <h3>{title}</h3>
      <p>{findingExplanation(finding)}</p>
      <details className="evidence-disclosure">
        <summary aria-label={`Show evidence for ${title}`}>Show evidence</summary>
        <ul className="evidence">{finding.evidence.map((item, index) => (
          <li key={index}><code>{item.path}{item.line ? `:${item.line}` : ""}</code><span>{item.detail}</span></li>
        ))}</ul>
      </details>
    </li>
  );
}

export function ReportList({ items, onOpen, onRemove }: { items: Report[]; onOpen: (report: Report) => void; onRemove?: (report: Report) => void }) {
  return (
    <ul className="report-list panel">
      {items.map((item) => (
        <li key={reportId(item)}>
          <span className="empty-icon"><Archive size={17} aria-hidden="true" /></span>
          <div className="list-desc"><strong>{item.name}</strong><span>v{item.version} · {item.coverage}</span></div>
          <button className="text-link" onClick={() => onOpen(item)} aria-label={`Open ${item.name} ${item.version}`}>Open</button>
          {onRemove && <button className="icon-button" onClick={() => onRemove(item)} aria-label={`Remove ${item.name} ${item.version}`}><Trash2 size={17} aria-hidden="true" /></button>}
        </li>
      ))}
    </ul>
  );
}

export function ReportView({ report, heading, sample, history, onNew, onSave, notice, backLabel = "New scan" }: {
  report: Report; heading: Ref<HTMLHeadingElement>; sample: boolean; history: Report[]; onNew: () => void; onSave?: () => void; notice: string; backLabel?: string;
}) {
  const [compareId, setCompareId] = useState("");
  const guidance = guidanceFor(report);
  const everyday = [...report.access.required, ...report.access.optional].filter((permission) => Object.hasOwn(commonPermissions, permission));
  const matchingIds = new Set(guidance.highlights.map((finding) => finding.id));
  const moreFindings = report.findings.filter((finding) => !matchingIds.has(finding.id));
  const quickFindings = guidance.highlights.slice(0, 3);
  const extraFindings = [...guidance.highlights.slice(3), ...moreFindings];
  const versions = history.filter((item) => reportId(item) !== reportId(report) && sameExtension(item, report));
  const base = versions.find((item) => reportId(item) === compareId);
  const changes = base ? compareAccess(base, report) : [];
  const saved = history.some((item) => reportId(item) === reportId(report));
  return (
    <section className="report reveal">
      <div className="report-header">
        <div>
          <div className="eyebrow"><FileSearch size={16} aria-hidden="true" /> {sample ? "Sample report" : "Extension report"}</div>
          <h1 ref={heading} tabIndex={-1}>{report.name}</h1>
          <p className="report-meta"><span>Version {report.version}</span>{report.browser && <span>{report.browser}</span>}</p>
        </div>
        <button className="button secondary" onClick={onNew}>{backLabel === "New scan" && <Plus size={17} aria-hidden="true" />}{backLabel}</button>
      </div>
      <section className="panel result-panel review-overview" aria-labelledby="review-overview-title">
        <div>
          <h2 id="review-overview-title">At a glance</h2>
          <span className={`review-badge is-${guidance.group}`}>{reviewGroups[guidance.group].label}</span>
          <p>{guidance.summary}</p>
        </div>
        <div className="review-next"><h3>What you can do</h3><p>{guidance.nextStep}</p></div>
      </section>
      <div className="report-grid">
        <div className="report-main">
          <section className="panel result-panel">
            <h2>What to look at</h2>
            {quickFindings.length ? <ul className="findings-list">{quickFindings.map((finding) => <FindingDetails key={finding.id} finding={finding} />)}</ul>
              : <p className="quiet">{guidance.limited ? "Extsafe found no major concerns in the files it could check." : "There are no findings that need a closer look."}</p>}
            {extraFindings.length > 0 && <details className="more-details">
              <summary>Show more findings</summary>
              <ul className="findings-list">{extraFindings.map((finding) => <FindingDetails key={finding.id} finding={finding} />)}</ul>
            </details>}
          </section>
          <section className="panel result-panel">
            <h2>Permissions</h2>
            <p className="panel-subtitle">These are capabilities the extension asks for. Optional permissions can be requested later.</p>
            {everyday.length > 0 && <details className="more-details">
              <summary>Everyday permissions</summary>
              <ul className="everyday-permissions">{everyday.map((permission) => (
                <li key={permission}><strong>{commonPermissions[permission].label}{report.access.optional.includes(permission) ? " (optional)" : ""}</strong><p>{commonPermissions[permission].description}</p></li>
              ))}</ul>
            </details>}
            <details className="more-details">
              <summary>Show all permission names and websites</summary>
              <div className="access-list">{(Object.entries(accessLabels) as [AccessKey, string][]).filter(([key]) => report.access[key].length > 0).map(([key, label]) => (
                <details className="access" key={key}><summary><strong>{label}</strong><span className="count">{report.access[key].length}</span><ChevronDown size={16} aria-hidden="true" /></summary>
                  <ul>{report.access[key].map((value) => <li key={value}><code>{value}</code></li>)}</ul>
                </details>
              ))}
              {!Object.values(report.access).some((values) => values.length) && <p>No permissions or website patterns were listed in the scan.</p>}</div>
            </details>
          </section>
          {versions.length > 0 && (
            <section className="panel result-panel">
              <h2><GitCompare size={18} aria-hidden="true" /> Compare permissions</h2>
              <label className="compare-label" htmlFor="compare">Earlier report</label>
              <select id="compare" value={compareId} onChange={(event) => setCompareId(event.target.value)}>
                <option value="">Choose a saved report</option>
                {versions.map((item) => <option key={reportId(item)} value={reportId(item)}>v{item.version} · {new Date(item.scannedAt).toLocaleString()}</option>)}
              </select>
              {base && (
                <div className="compare-results" aria-live="polite">
                  {(!report.id || !base.id) && <p>These reports match by name. Confirm they’re for the same extension.</p>}
                  {changes.length ? changes.map(({ label, added, removed }) => (
                    <div key={label}><h3>{label}</h3><ul>
                      {added.map((item) => <li key={`+${item}`}><span>Added</span> <code>{item}</code></li>)}
                      {removed.map((item) => <li key={`-${item}`}><span>Removed</span> <code>{item}</code></li>)}
                    </ul></div>
                  )) : <p>No declared access changed.</p>}
                </div>
              )}
            </section>
          )}
        </div>
        <aside className="report-aside">
          <section className="panel result-panel">
            <h2><Braces size={19} aria-hidden="true" /> What was checked</h2>
            <p className="panel-subtitle">{report.coverage === "Manifest only"
              ? "Extsafe checked the permission list. This scan did not include script files."
              : report.coverage === "Installed inventory" ? "Extsafe checked the details your browser provided."
                : <>{report.files.total ? <>Extsafe checked <strong>{report.files.scanned} of {report.files.total}</strong> script files.</>
                  : "Extsafe checked the permission list. There were no script files available to check."}{guidance.limited && " Part of the package could not be checked."}</>}</p>
            <p className="panel-subtitle">This scan can show what the extension could do. It does not show what it does while you browse.</p>
            <details className="more-details">
              <summary>Technical details</summary>
              <ul className="coverage-notes">{report.notes.map((note) => <li key={note}>{note}</li>)}</ul>
              {report.fileName && <div className="detail"><span>File</span><code>{report.fileName}</code></div>}
              {report.id && <div className="detail"><span>Declared extension ID</span><code>{report.id}</code></div>}
              {report.digest && <div className="detail"><span>SHA-256</span><code>{report.digest}</code></div>}
              <div className="detail"><span>Ruleset</span><code>{report.rulesetVersion}</code></div>
            </details>
          </section>
          <section className="panel result-panel">
            <h2><Bookmark size={19} aria-hidden="true" /> Keep this report</h2>
            <p className="panel-subtitle">{onSave ? "Save it on this device or export a JSON copy." : "Export a JSON copy to keep this report."}</p>
            {onSave && <button className="button primary" disabled={saved} onClick={onSave}><Clock3 size={17} aria-hidden="true" />{saved ? "Saved on this device" : "Save to history"}</button>}
            <button className="button secondary" onClick={() => downloadJson(report, `extsafe-${report.name.replace(/[^a-z0-9]+/gi, "-").slice(0, 48)}.json`)}><Download size={17} aria-hidden="true" /> Export JSON</button>
            {notice && <p className="notice">{notice}</p>}
          </section>
        </aside>
      </div>
    </section>
  );
}
