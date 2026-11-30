import { useEffect, useRef, useState, type FormEvent } from "react";
import { BookOpen, Copy, Download, Link2, MonitorDown } from "lucide-react";
import { isRecord } from "@extsafe/report";
import { readPackage } from "./file-transfer";

const firefoxStore = "https://addons.mozilla.org";
const downloadDirectory = `${import.meta.env.BASE_URL}downloads/`;
const downloads = {
  "windows-x64": { label: "Windows · Intel or AMD", file: "Extsafe-Windows-x64.exe" },
  "windows-arm64": { label: "Windows · ARM", file: "Extsafe-Windows-arm64.exe" },
  linux: { label: "Linux · Recommended", file: "Extsafe-macOS-Linux.zip" },
  mac: { label: "macOS · Recommended", file: "Extsafe-macOS-Linux.zip" },
  "mac-arm64": { label: "macOS · Apple Silicon", file: "Extsafe-macOS-arm64.zip" },
  "mac-x64": { label: "macOS · Intel", file: "Extsafe-macOS-x64.zip" },
  "linux-x64": { label: "Linux · Intel or AMD", file: "Extsafe-Linux-x64.zip" },
  "linux-arm64": { label: "Linux · ARM", file: "Extsafe-Linux-arm64.zip" },
};
type Target = keyof typeof downloads;
const startCommand = "sh start.sh";
const openReport = <>Keep the tool window open. If the report doesn’t open automatically, copy the full private report address from the tool window and paste it into your browser.</>;

function defaultTarget(): Target | "" {
  const agent = navigator.userAgent;
  if (/Android|iPhone|iPad|Mobile|CrOS/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1)) return "";
  if (/Windows/.test(agent)) return /ARM64/.test(agent) ? "windows-arm64" : "windows-x64";
  if (/Macintosh/.test(agent)) return "mac";
  if (/Linux/.test(agent)) return "linux";
  return "";
}

function UnixLaunchSteps({ file, linux }: { file: string; linux: boolean }) {
  const [feedback, setFeedback] = useState("");

  async function copyCommand() {
    try {
      await navigator.clipboard.writeText(startCommand);
      setFeedback("Command copied.");
    } catch {
      setFeedback("Couldn’t copy automatically. Select and copy the command above.");
    }
  }

  return (
    <section className="launch-steps">
      <h3>{linux ? "Run on Linux" : "Run on macOS"}</h3>
      <ol>
        <li>Select <strong>Download Extsafe</strong> above to save <strong>{file}</strong>.</li>
        <li>Find the ZIP in Downloads. {linux
          ? <>Right-click it and choose <strong>Extract Here</strong> or <strong>Extract All</strong>.</>
          : <>Double-click it to extract the files.</>} Open the folder containing the extracted <code>start.sh</code> file.</li>
        <li>Open Terminal in that folder. {linux && <>If your file manager offers <strong>Open in Terminal</strong>, use it inside the folder.</>}
          <details className="more-details">
            <summary>How do I open Terminal in this folder?</summary>
            <p>Open Terminal from your apps. Type <code>cd</code> followed by a space, then paste the folder’s full path inside double quotes and press <strong>Enter</strong>.</p>
          </details>
        </li>
        <li>Select <strong>Copy command</strong>, paste the command into Terminal, and press <strong>Enter</strong>.
          <div className="launch-command">
            <pre><code>{startCommand}</code></pre>
            <button type="button" className="button secondary" onClick={copyCommand}>
              <Copy size={16} aria-hidden="true" /> Copy command
            </button>
          </div>
          <p role="status" className="command-feedback">{feedback}</p>
          <p><code>sh</code> runs <code>start.sh</code>, the file that starts Extsafe.</p>
        </li>
        <li>{openReport} The scan starts when the report loads.</li>
      </ol>
      {linux
        ? <p>Using WSL? Run the command in your Linux terminal. Use the Windows download to scan Windows browser profiles.</p>
        : <p>macOS may require a signed and notarized release.</p>}
    </section>
  );
}

export function DesktopDownload({ compact = false }: { compact?: boolean }) {
  const [target, setTarget] = useState<Target | "">(defaultTarget);
  const [available, setAvailable] = useState<string[]>();
  const chosen = useRef(false);
  useEffect(() => {
    const abort = new AbortController();
    const navigatorWithHints = navigator as Navigator & {
      userAgentData?: { getHighEntropyValues(hints: string[]): Promise<{ architecture?: string }> };
    };
    if (defaultTarget() === "windows-x64") {
      void navigatorWithHints.userAgentData?.getHighEntropyValues(["architecture"]).then(({ architecture }) => {
        if (!abort.signal.aborted && !chosen.current && architecture?.toLowerCase() === "arm") setTarget("windows-arm64");
      }).catch(() => {});
    }
    void fetch(`${downloadDirectory}manifest.json`, { signal: abort.signal })
      .then(async (response) => {
        const value: unknown = response.ok ? await response.json() : undefined;
        if (isRecord(value) && Array.isArray(value.files)) return value.files.filter((file): file is string => typeof file === "string");
        return [];
      }).then(setAvailable).catch(() => { if (!abort.signal.aborted) setAvailable([]); });
    return () => abort.abort();
  }, []);
  const file = target ? downloads[target].file : undefined;
  return (
    <section className={compact ? "panel download-card download-feature" : "panel result-panel download-card download-feature"}>
      <div className="guide-heading"><span className="section-icon"><MonitorDown size={21} aria-hidden="true" /></span>
        <h2>Scan what’s installed</h2></div>
      <p>Download the desktop tool to scan the extension files already on this computer. It opens your report in your browser.</p>
      <label className="download-label" htmlFor="desktop-platform">Your computer</label>
      <select id="desktop-platform" value={target} onChange={(event) => { chosen.current = true; setTarget(event.target.value as Target | ""); }}>
        <option value="">Choose your operating system</option>
        {Object.entries(downloads).map(([key, { label }]) => <option key={key} value={key}>{label}</option>)}
      </select>
      {file && available?.includes(file) && <a className="button primary" href={`${downloadDirectory}${file}`} download>
        <Download size={17} aria-hidden="true" /> Download Extsafe
      </a>}
      {file && available?.includes(file) && <span className="download-note">Unsigned desktop preview</span>}
      {!target && <span className="download-note">The desktop tool runs on a computer. You can scan files on your phone with the web scanner.</span>}
      {!compact && file && available?.includes(file) && (target.startsWith("windows")
        ? <>
          <p>Double-click <strong>{file}</strong> in Downloads. To check your processor, open <strong>Settings → System → About</strong> and look for <strong>System type</strong>.</p>
          <p>{openReport}</p>
        </>
        : <UnixLaunchSteps key={target} file={file} linux={target.startsWith("linux")} />)}
      {file && available && !available.includes(file) && <p>Desktop downloads are unavailable for this selection. You can still use the web scanner.</p>}
      {compact && <a className="text-link" href="#tool"><BookOpen size={16} aria-hidden="true" /> How to run the tool</a>}
    </section>
  );
}

export function DesktopInstructions() {
  return (
    <section className="tool-page reveal">
      <h1>Scan installed extensions.</h1>
      <p className="lede">Use the desktop tool when you have no extension file. The report opens on a private address on your computer.</p>
      <div className="tool-grid">
        <DesktopDownload />
        <div className="panel method-list">
          <section><h2>Which browsers it can scan</h2><p>Extsafe looks for Chrome, Edge, Firefox, Chromium, Brave, Vivaldi, and Opera profiles. The results show the profiles it found. Safari extensions can be checked in the web scanner if you have their package.</p>
            <details className="more-details"><summary>Scan a profile in a custom folder</summary>
              <p>Add <code>--chromium-profile "path to profile"</code> or <code>--firefox-profile "path to profile"</code> to your terminal command. Choose the folder that contains the browser profile, such as the one shown on <code>chrome://version</code> or <code>about:profiles</code>.</p>
            </details>
          </section>
          <section><h2>When you’re done</h2><p>Export your results if you want to keep them, then select <strong>Finish and close tool</strong> or close the tool’s terminal window.</p></section>
        </div>
      </div>
    </section>
  );
}

function parseListing(input: string) {
  try {
    const value = new URL(input.trim());
    if (value.protocol !== "https:" || value.username || value.password || value.port) return;
    const segments = value.pathname.split("/").filter(Boolean);
    if (value.origin === firefoxStore && (segments.length === 3 || segments.length === 4)) {
      const [browser, kind, slug] = segments.slice(-3);
      if (browser === "firefox" && kind === "addon" && /^[a-z0-9_-]+$/i.test(slug)) return { browser: "Firefox", slug };
    }
    const id = segments.at(-1);
    if (id && /^[a-p]{32}$/.test(id)) {
      if ((value.origin === "https://chromewebstore.google.com" && segments[0] === "detail") ||
          (value.origin === "https://chrome.google.com" && segments[0] === "webstore" && segments[1] === "detail")) return { browser: "Chrome" };
      if (value.origin === "https://microsoftedge.microsoft.com" && segments.includes("addons") && segments.includes("detail")) return { browser: "Edge" };
    }
  } catch {
    // The visible form supplies instructions for malformed and unsupported URLs.
  }
}

export function StoreCheck({ onScan, active, scanning }: { onScan: (file: File) => void; active: boolean; scanning: boolean }) {
  const [link, setLink] = useState("");
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => {
    request.current?.abort();
    request.current = null;
  }, []);
  useEffect(() => { if (!active || scanning) request.current?.abort(); }, [active, scanning]);

  async function checkListing(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const listing = parseListing(link);
    if (!listing) {
      setFeedback("Copy the full address from an extension’s page in Firefox Add-ons, the Chrome Web Store, or Edge Add-ons.");
      return;
    }
    if (!listing.slug) {
      setFeedback(`${listing.browser} listings do not provide a file through Extsafe. If it’s already installed, use the desktop tool. To check before installing, ask the publisher for a package or source ZIP.`);
      return;
    }
    setLoading(true);
    setFeedback("");
    const controller = new AbortController();
    request.current = controller;
    let timedOut = false;
    const timeout = window.setTimeout(() => { timedOut = true; controller.abort(); }, 20_000);
    const options: RequestInit = { credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", signal: controller.signal };
    try {
      const response = await fetch(`${firefoxStore}/api/v5/addons/addon/${listing.slug}/`, options);
      if (!response.ok) throw new Error("Listing unavailable");
      const data: unknown = await response.json();
      const version = isRecord(data) && isRecord(data.current_version) ? data.current_version : undefined;
      const file = isRecord(version?.file) ? version.file : undefined;
      if (typeof file?.url !== "string") throw new Error("Package unavailable");
      const url = new URL(file.url);
      if (url.origin !== firefoxStore || url.username || url.password || !/^\/firefox\/downloads\/file\/\d+\/[^/]+\.xpi$/i.test(url.pathname)) throw new Error("Package location unavailable");
      const downloaded = await readPackage(await fetch(url, options), url.pathname.split("/").at(-1)!);
      if (!controller.signal.aborted) onScan(downloaded);
    } catch {
      if (timedOut || !controller.signal.aborted) setFeedback("Extsafe couldn’t fetch this Firefox package. You can save the package from its official listing and choose the file below.");
    } finally {
      window.clearTimeout(timeout);
      if (request.current === controller) {
        request.current = null;
        setLoading(false);
      }
    }
  }

  return (
    <div className="store-check">
      <form onSubmit={checkListing}>
        <label htmlFor="store-link">Paste the extension’s store link</label>
        <div className="store-input">
          <input id="store-link" value={link} maxLength={2048} placeholder="https://addons.mozilla.org/…" inputMode="url"
            onChange={(event) => { request.current?.abort(); setLink(event.target.value); setFeedback(""); }} required />
          <button className="button primary" disabled={loading || scanning}><Link2 size={16} aria-hidden="true" />{loading ? "Getting package…" : "Check link"}</button>
        </div>
      </form>
      <p>Copy the address from the extension’s store page. Firefox links can be scanned directly. Chrome and Edge links show other ways to get the file.</p>
      {feedback && <p className="notice" role="status">{feedback} <a href="#tool">Desktop tool instructions</a></p>}
    </div>
  );
}

export function PackageHelp() {
  return (
    <details className="package-help">
      <summary>How do I get an extension file?</summary>
      <ul>
        <li><strong>Firefox.</strong> On the official add-on page, open <strong>See all versions</strong>. Right-click the download link for the version you want and choose <strong>Save Link As</strong>. Keep the <code>.xpi</code> file as it is.</li>
        <li><strong>Chrome and Edge.</strong> Use the desktop tool for an extension you already have. To check one before installation, use a package or source ZIP published by its developer. A <code>.crx</code> is a packaged Chromium extension.</li>
        <li><strong>Developer files.</strong> A ZIP is a compressed copy of a folder. Select a ZIP from the developer that contains <code>manifest.json</code>, the file that describes the extension. Selecting the manifest alone checks declared permissions.</li>
      </ul>
    </details>
  );
}
