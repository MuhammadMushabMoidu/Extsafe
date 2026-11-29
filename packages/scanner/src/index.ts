import { parse } from "@babel/parser";
import { BlobReader, ZipReader, type FileEntry } from "@zip.js/zip.js";
import { RULESET_VERSION, accessFindings, isRecord, manifestAccess, strings, type Evidence, type Finding, type Report } from "@extsafe/report";

const MiB = 1024 * 1024;
export const MAX_PACKAGE_BYTES = 20 * MiB;
const MAX_UNPACKED_BYTES = 80 * MiB;
const MAX_MANIFEST_BYTES = MiB;
const MAX_SCRIPT_BYTES = 2 * MiB;
const MAX_SCRIPT_BUDGET = 16 * MiB;
const MAX_ENTRIES = 4000;
const rank = { high: 0, review: 1, info: 2 };
const decoder = new TextDecoder("utf-8", { fatal: true });

export type ScanProgress = { phase: "Reading package" | "Checking manifest" | "Inspecting scripts"; done: number; total: number };
type Progress = (value: ScanProgress) => void;

function readManifest(text: string): Record<string, unknown> {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("The manifest contains invalid JSON.");
  }
  if (!isRecord(data) || typeof data.name !== "string" || !data.name.trim() ||
      typeof data.version !== "string" || !data.version.trim() ||
      (data.manifest_version !== 2 && data.manifest_version !== 3)) {
    throw new Error("The manifest must include a name, a version, and manifest_version 2 or 3.");
  }
  return data;
}

function makeReport(manifest: Record<string, unknown>, fileName: string, digest: string, coverage: Report["coverage"]): Report {
  const access = manifestAccess(manifest);
  const settings = isRecord(manifest.browser_specific_settings) ? manifest.browser_specific_settings : manifest.applications;
  const gecko = isRecord(settings) && isRecord(settings.gecko) ? settings.gecko : undefined;
  const report: Report = {
    schemaVersion: 1, rulesetVersion: RULESET_VERSION,
    name: String(manifest.name), version: String(manifest.version), manifestVersion: Number(manifest.manifest_version),
    id: typeof gecko?.id === "string" && gecko.id ? gecko.id : undefined,
    fileName, digest, scannedAt: new Date().toISOString(), coverage,
    access, findings: accessFindings(access), notes: [], files: { scanned: 0, total: 0 },
  };
  const fields = ["permissions", "optional_permissions", "host_permissions", "optional_host_permissions"];
  const malformed = fields.filter((field) =>
    manifest[field] !== undefined && (!Array.isArray(manifest[field]) || manifest[field].some((value: unknown) => typeof value !== "string")));
  const contentScripts = manifest.content_scripts;
  if (contentScripts !== undefined && (!Array.isArray(contentScripts) || contentScripts.some(
    (script) => !isRecord(script) || !Array.isArray(script.matches) || script.matches.some((value: unknown) => typeof value !== "string"),
  ))) malformed.push("content_scripts");
  if (malformed.length) {
    if (report.coverage === "Package") report.coverage = "Partial package";
    report.notes.push(`Some manifest fields could not be fully read: ${malformed.join(", ")}.`);
  }
  return report;
}

function sortFindings(report: Report) {
  report.findings.sort((first, second) => rank[first.severity] - rank[second.severity] || first.id.localeCompare(second.id));
  return report;
}

function normalizePath(path: string) {
  const parts = path.replace(/\/$/, "").split("/");
  if (parts.some((part) => !part || part === "." || part === ".." || /[\\:\u0000-\u001f]/.test(part))) {
    throw new Error("The archive contains an invalid file path.");
  }
  return parts.join("/");
}

function zipPayload(file: Blob, bytes: Uint8Array) {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4) return file;
  if (bytes[0] !== 0x43 || bytes[1] !== 0x72 || bytes[2] !== 0x32 || bytes[3] !== 0x34) return null;
  if (bytes.length < 16) throw new Error("The CRX header is incomplete.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(4, true) !== 3) throw new Error("Only CRX3 packages are supported. Try a ZIP of the extension project.");
  const start = 12 + view.getUint32(8, true);
  if (start + 4 > bytes.length || view.getUint32(start, true) !== 0x04034b50) {
    throw new Error("The CRX3 package has an invalid ZIP payload.");
  }
  return file.slice(start);
}

async function readEntry(entry: FileEntry, limit: number) {
  if (entry.encrypted || entry.uncompressedSize > limit) throw new Error("This archive entry is encrypted or exceeds the scan limit.");
  const buffer = new Uint8Array(entry.uncompressedSize);
  let offset = 0;
  await entry.getData(new WritableStream<Uint8Array>({
    write(chunk) {
      if (offset + chunk.byteLength > buffer.byteLength) throw new Error("The archive entry exceeds its declared size.");
      buffer.set(chunk, offset);
      offset += chunk.byteLength;
    },
  }), { checkSignature: true, useWebWorkers: false, useCompressionStream: true });
  if (offset !== buffer.byteLength) throw new Error("The archive entry is incomplete.");
  return decoder.decode(buffer);
}

type Node = Record<string, unknown>;

function memberPath(node: unknown): string {
  if (!isRecord(node)) return "";
  if (node.type === "Identifier") return typeof node.name === "string" ? node.name : "";
  if (node.type !== "MemberExpression" && node.type !== "OptionalMemberExpression") return "";
  let parent = node.object;
  const parts: string[] = [];
  let member: Node = node;
  while (parts.length < 6) {
    const property = member.property;
    if (!isRecord(property)) return "";
    const name = member.computed ? property.value : property.name;
    if (typeof name !== "string") return "";
    parts.unshift(name);
    if (!isRecord(parent)) return "";
    if (parent.type === "Identifier" && typeof parent.name === "string") {
      return [parent.name, ...parts].join(".");
    }
    if (parent.type !== "MemberExpression" && parent.type !== "OptionalMemberExpression") return "";
    member = parent;
    parent = member.object;
  }
  return "";
}

const scriptRules: Record<string, Omit<Finding, "evidence">> = {
  "runtime-code": {
    id: "runtime-code", title: "Code evaluation call", severity: "review",
    summary: "A script contains a call that can evaluate text as JavaScript.",
    nextStep: "Review where the evaluated text comes from and whether the extension needs this behavior.",
  },
  "clipboard-call": {
    id: "clipboard-call", title: "Clipboard read call", severity: "review",
    summary: "A script calls the browser’s clipboard read interface.",
    nextStep: "Review when the call runs and whether the user directly requests it.",
  },
  "cookie-call": {
    id: "cookie-call", title: "Browser cookie API call", severity: "review",
    summary: "A script calls an extension API that reads browser cookies.",
    nextStep: "Review what triggers the call and which sites it requests.",
  },
};

function scanScript(source: string, path: string, evidence: Map<string, Evidence[]>) {
  const tree = parse(source, { sourceType: "unambiguous", attachComment: false, plugins: ["jsx"] });
  const stack: unknown[] = [tree];
  while (stack.length) {
    const node = stack.pop();
    if (!isRecord(node) || typeof node.type !== "string") continue;
    if (node.type === "CallExpression" || node.type === "OptionalCallExpression" || node.type === "NewExpression") {
      const method = memberPath(node.callee);
      const rule = /^(?:(?:window|globalThis|self)\.)?(?:eval|Function)$/.test(method) ? "runtime-code"
        : /^navigator\.clipboard\.read(?:Text)?$/.test(method) ? "clipboard-call"
        : /^(?:chrome|browser)\.cookies\.get(?:All)?$/.test(method) ? "cookie-call"
        : undefined;
      if (rule) {
        const matches = evidence.get(rule) ?? [];
        if (matches.length < 12) {
          const line = isRecord(node.loc) && isRecord(node.loc.start) && typeof node.loc.start.line === "number"
            ? node.loc.start.line : undefined;
          matches.push({ path, detail: method, line });
          evidence.set(rule, matches);
        }
      }
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) {
        for (let index = value.length - 1; index >= 0; index--) stack.push(value[index]);
      } else if (isRecord(value) && typeof value.type === "string") {
        stack.push(value);
      }
    }
  }
}

function referencedScripts(manifest: Record<string, unknown>) {
  const background = isRecord(manifest.background) ? manifest.background : {};
  const scripts = Array.isArray(manifest.content_scripts) ? manifest.content_scripts : [];
  return strings([
    background.service_worker, ...strings(background.scripts),
    ...scripts.flatMap((script) => isRecord(script) ? strings(script.js) : []),
  ]);
}

async function scanArchive(payload: Blob, fileName: string, digest: string, progress: Progress) {
  const reader = new ZipReader(new BlobReader(payload), { useWebWorkers: false, useCompressionStream: true });
  const files = new Map<string, FileEntry>();
  const paths = new Set<string>();
  let expanded = 0;
  try {
    for await (const entry of reader.getEntriesGenerator()) {
      if (paths.size >= MAX_ENTRIES) throw new Error("The archive contains more than 4,000 entries.");
      const path = normalizePath(entry.filename);
      if (paths.has(path)) throw new Error("The archive contains duplicate file paths.");
      paths.add(path);
      if (entry.directory) continue;
      if (!Number.isSafeInteger(entry.uncompressedSize) || entry.uncompressedSize < 0) throw new Error("An archive size field is invalid.");
      expanded += entry.uncompressedSize;
      if (expanded > MAX_UNPACKED_BYTES) throw new Error("The archive exceeds the 80 MiB expanded limit.");
      files.set(path, entry);
    }
    const nested = [...files.keys()].filter((path) => /^[^/]+\/manifest\.json$/.test(path));
    const manifestPath = files.has("manifest.json") ? "manifest.json" : nested.length === 1 ? nested[0] : undefined;
    if (!manifestPath) throw new Error("Choose a package with one manifest.json at its root or in a single project folder.");
    const prefix = manifestPath.slice(0, -"manifest.json".length);
    progress({ phase: "Checking manifest", done: 0, total: 0 });
    const manifest = readManifest(await readEntry(files.get(manifestPath)!, MAX_MANIFEST_BYTES));
    const report = makeReport(manifest, fileName, digest, "Package");
    const locale = typeof manifest.default_locale === "string" && /^[a-z0-9_-]+$/i.test(manifest.default_locale)
      ? manifest.default_locale : "en";
    const message = /^__MSG_(.+)__$/.exec(report.name);
    const messages = files.get(`${prefix}_locales/${locale}/messages.json`);
    if (message && messages) {
      try {
        const entries: unknown = JSON.parse(await readEntry(messages, MAX_MANIFEST_BYTES));
        if (isRecord(entries)) {
          const key = Object.keys(entries).find((candidate) => candidate.toLowerCase() === message[1].toLowerCase());
          const value = key ? entries[key] : undefined;
          if (isRecord(value) && typeof value.message === "string" && value.message.trim()) report.name = value.message;
        }
      } catch {
        report.notes.push("The localized extension name could not be read.");
      }
    }
    const references = new Set(referencedScripts(manifest).map((path) => prefix + path.replace(/^\.\//, "").replace(/^\//, "")));
    const missing = [...references].filter((path) => !files.has(path));
    const entries = [...files.entries()]
      .filter(([path]) => path.startsWith(prefix) && (/\.(?:js|mjs|cjs)$/i.test(path) || references.has(path)))
      .sort(([first], [second]) => Number(references.has(second)) - Number(references.has(first)) || first.localeCompare(second));
    report.files.total = entries.length;
    let scriptBytes = 0;
    let skipped = 0;
    let unreadable = 0;
    const maxUpdates = Math.max(1, Math.ceil(entries.length / 40));
    const evidence = new Map<string, Evidence[]>();
    progress({ phase: "Inspecting scripts", done: 0, total: entries.length });
    for (const [index, [path, entry]] of entries.entries()) {
      if (entry.uncompressedSize > MAX_SCRIPT_BYTES || scriptBytes + entry.uncompressedSize > MAX_SCRIPT_BUDGET) {
        skipped++;
      } else {
        scriptBytes += entry.uncompressedSize;
        try {
          scanScript(await readEntry(entry, MAX_SCRIPT_BYTES), path.slice(prefix.length), evidence);
          report.files.scanned++;
        } catch {
          unreadable++;
        }
      }
      if ((index + 1) % maxUpdates === 0 || index + 1 === entries.length) {
        progress({ phase: "Inspecting scripts", done: index + 1, total: entries.length });
      }
    }
    if (skipped) report.notes.push(`${skipped} script files exceeded a scan size limit.`);
    if (unreadable) report.notes.push(`${unreadable} script files could not be read or parsed.`);
    if (missing.length) report.notes.push(`${missing.length} manifest-listed script files were missing from the archive.`);
    if (skipped || unreadable || missing.length) report.coverage = "Partial package";
    for (const [rule, matches] of evidence) report.findings.push({ ...scriptRules[rule], evidence: matches });
    report.notes.push("Static analysis covers the manifest and supported JavaScript files. Publisher signatures and live behavior are outside this scan.");
    return sortFindings(report);
  } finally {
    await reader.close();
  }
}

export async function scanFile(file: File, progress: Progress = () => {}): Promise<Report> {
  if (!file.size) throw new Error("The selected file is empty.");
  if (file.size > MAX_PACKAGE_BYTES) throw new Error("Choose a package smaller than or equal to 20 MiB.");
  progress({ phase: "Reading package", done: 0, total: 0 });
  const buffer = await file.arrayBuffer();
  const payload = zipPayload(file, new Uint8Array(buffer));
  const hash = await crypto.subtle.digest("SHA-256", buffer);
  const digest = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
  if (payload) return scanArchive(payload, file.name, digest, progress);
  if (file.size > MAX_MANIFEST_BYTES) throw new Error("Choose a CRX3, XPI, ZIP, or a manifest.json under 1 MiB.");
  const text = await file.text();
  if (!text.trimStart().startsWith("{")) throw new Error("This file is not a recognized CRX3, XPI, ZIP, or JSON manifest.");
  progress({ phase: "Checking manifest", done: 0, total: 0 });
  const report = makeReport(readManifest(text), file.name, digest, "Manifest only");
  report.notes.push("Import the extension package to inspect JavaScript files. The manifest describes declared access.");
  return sortFindings(report);
}
