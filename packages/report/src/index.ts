export const RULESET_VERSION = "1.0.0";

export const accessLabels = {
  required: "Required permissions",
  optional: "Optional permissions",
  hosts: "Required sites",
  optionalHosts: "Optional sites",
  scripts: "Content script matches",
} as const;

export type AccessKey = keyof typeof accessLabels;
export type Access = Record<AccessKey, string[]>;
export type Severity = "high" | "review" | "info";
export type Coverage = "Package" | "Partial package" | "Manifest only" | "Installed inventory";

export interface Evidence {
  path: string;
  detail: string;
  line?: number;
}

export interface Finding {
  id: string;
  title: string;
  severity: Severity;
  summary: string;
  nextStep: string;
  evidence: Evidence[];
}

export interface Report {
  schemaVersion: 1;
  rulesetVersion: string;
  name: string;
  version: string;
  manifestVersion?: number;
  browser?: string;
  id?: string;
  fileName?: string;
  digest?: string;
  enabled?: boolean;
  scannedAt: string;
  coverage: Coverage;
  notes: string[];
  access: Access;
  findings: Finding[];
  files: { scanned: number; total: number };
}

export const severityLabels: Record<Severity, string> = {
  high: "High priority",
  review: "Review",
  info: "Information",
};

export function reviewPriority(report: Report) {
  if (report.findings.some(({ severity }) => severity === "high")) return "High review priority";
  if (report.findings.some(({ severity }) => severity === "review")) return "Review recommended";
  if (report.coverage !== "Package") return "Limited evidence";
  return "Low review priority";
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const strings = (value: unknown): string[] => Array.isArray(value)
  ? [...new Set(value.filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter(Boolean))].sort()
  : [];

function isHost(value: string) {
  return value === "<all_urls>" || value.includes("://");
}

export function manifestAccess(manifest: Record<string, unknown>): Access {
  const required = strings(manifest.permissions);
  const optional = strings(manifest.optional_permissions);
  const contentScripts = Array.isArray(manifest.content_scripts) ? manifest.content_scripts : [];
  return {
    required: required.filter((value) => !isHost(value)),
    optional: optional.filter((value) => !isHost(value) && !required.includes(value)),
    hosts: strings([...strings(manifest.host_permissions), ...required.filter(isHost)]),
    optionalHosts: strings([...strings(manifest.optional_host_permissions), ...optional.filter(isHost)]),
    scripts: strings(contentScripts.flatMap((script) => isRecord(script) ? strings(script.matches) : [])),
  };
}

function spansSites(pattern: string) {
  return pattern === "<all_urls>" || /^(\*|http|https|ftp|file):\/\/\*(?:\/|$)/i.test(pattern);
}

const permissionRules: Record<string, [title: string, summary: string, nextStep: string]> = {
  cookies: ["Cookie access", "With site access, the extension can read or change cookies. Some cookies identify signed-in sessions.", "Check which websites are listed and whether the feature needs cookies."],
  history: ["Browsing history access", "The extension can access the browser’s history through its extension API.", "Check whether reading or managing history is part of its stated purpose."],
  clipboardRead: ["Clipboard read access", "The extension can request access to content in your clipboard.", "Check whether reading copied content is part of the feature you use."],
  nativeMessaging: ["Communication with a desktop application", "The extension can communicate with a separately installed native application.", "Check the identity and purpose of the companion desktop application."],
  management: ["Extension management access", "The extension can inspect installed items and may be able to manage them within browser limits.", "Check why the extension needs visibility into other extensions."],
  debugger: ["Browser debugging access", "The extension can use the browser’s debugging interface for inspected targets.", "Check whether debugging is central to the extension’s purpose."],
  proxy: ["Proxy configuration access", "The extension can configure how the browser routes network requests.", "Check who controls the proxy and whether the extension needs it."],
};

export function accessFindings(access: Access, inventory = false): Finding[] {
  const findings: Finding[] = [];
  const scope: Record<"hosts" | "optionalHosts" | "scripts", string> = {
    hosts: inventory ? "Inventory · host permissions" : "manifest.json · host access",
    optionalHosts: "manifest.json · optional host access",
    scripts: "manifest.json · content script matches",
  };
  const broad = (["hosts", "optionalHosts", "scripts"] as const).flatMap((key) =>
    access[key].filter(spansSites).map((detail) => ({ path: scope[key], detail })));
  if (broad.length) {
    const runsOnManySites = access.scripts.some(spansSites);
    findings.push({
      id: "broad-sites",
      title: runsOnManySites ? "Content scripts can run across many sites" : "Broad website access",
      severity: runsOnManySites ? "high" : "review",
      summary: runsOnManySites
        ? "The manifest matches content scripts to a wide range of sites. Those scripts can interact with pages that match."
        : "The extension declares access across a wide range of sites. Optional access needs a separate grant.",
      nextStep: "Check whether the feature needs this reach and restrict site access in browser settings where possible.",
      evidence: broad.slice(0, 12),
    });
  }
  for (const [permission, [title, summary, nextStep]] of Object.entries(permissionRules)) {
    const required = access.required.includes(permission);
    if (!required && !access.optional.includes(permission)) continue;
    findings.push({
      id: `permission-${permission}`,
      severity: required ? "review" : "info",
      title: required ? title : `Optional ${title.charAt(0).toLowerCase()}${title.slice(1)}`,
      summary,
      nextStep,
      evidence: [{ path: inventory ? "Inventory · permissions" : "manifest.json", detail: `${permission} (${inventory ? "reported" : required ? "required" : "optional"})` }],
    });
  }
  return findings;
}

export function inventoryReport(item: {
  id: string; name: string; version: string; enabled: boolean; permissions?: string[]; hostPermissions?: string[];
}, browser: string): Report {
  const access = manifestAccess({ permissions: item.permissions, host_permissions: item.hostPermissions });
  const notes = ["The browser provided installed metadata. Import the matching package to inspect scripts and manifest declarations."];
  if (item.permissions === undefined) notes.push("This browser did not return the list of API permissions.");
  if (item.hostPermissions === undefined) notes.push("This browser did not return the list of site permissions.");
  return {
    schemaVersion: 1, rulesetVersion: RULESET_VERSION, name: item.name, version: item.version,
    id: item.id, enabled: item.enabled, browser, scannedAt: new Date().toISOString(),
    coverage: "Installed inventory", notes, access, findings: accessFindings(access, true), files: { scanned: 0, total: 0 },
  };
}

export function sameExtension(first: Report, second: Report) {
  if (first.id && second.id) return first.id === second.id;
  return first.name.trim().toLowerCase() === second.name.trim().toLowerCase();
}

export function compareAccess(before: Report, after: Report) {
  return (Object.keys(accessLabels) as AccessKey[]).map((key) => ({
    label: accessLabels[key],
    added: after.access[key].filter((permission) => !before.access[key].includes(permission)),
    removed: before.access[key].filter((permission) => !after.access[key].includes(permission)),
  })).filter(({ added, removed }) => added.length || removed.length);
}

export function downloadJson(data: unknown, fileName: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
