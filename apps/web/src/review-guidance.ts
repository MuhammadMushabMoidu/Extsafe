import type { Finding, Report } from "@extsafe/report";

export const reviewGroups = {
  first: { label: "Review first", help: "Start with these. They have access that can substantially affect your browser or several findings that are worth checking together." },
  access: { label: "Check access", help: "Check whether the permissions make sense for what you use the extension for." },
  clear: { label: "No major concerns", help: "Extsafe found no major concerns in the checks it ran. Keep these extensions updated and remove ones you no longer use." },
  incomplete: { label: "Not fully checked", help: "Some files were unavailable or could not be read. Open a report to see what Extsafe could check." },
} as const;

export type ReviewGroup = keyof typeof reviewGroups;
export const groupOrder: ReviewGroup[] = ["first", "access", "incomplete", "clear"];

const names: Record<string, string> = {
  "broad-sites": "Works across many websites",
  "permission-history": "Can see pages you’ve visited",
  "permission-cookies": "Can access website cookies",
  "permission-clipboardRead": "Can read what you copied",
  "permission-nativeMessaging": "Can talk to a desktop app",
  "permission-management": "Can see or manage other extensions",
  "permission-debugger": "Can inspect browser tabs in detail",
  "permission-proxy": "Can change how your browser connects",
  "clipboard-call": "Contains code that reads what you copied",
  "cookie-call": "Contains code that reads website cookies",
  "runtime-code": "Contains code that can turn text into instructions",
};

const explanations: Record<string, string> = {
  "permission-history": "This gives the extension access to the pages your browser remembers visiting.",
  "permission-cookies": "Cookies can hold website preferences and help keep you signed in. The extension also needs permission for the website.",
  "permission-clipboardRead": "The extension can read items you copy, which could include private messages or passwords.",
  "permission-nativeMessaging": "The extension can exchange information with a separate app installed on your computer.",
  "permission-management": "The extension can list other extensions and may be able to change whether some are enabled.",
  "permission-debugger": "This can give an extension detailed access to pages it inspects. It can be useful for developer tools.",
  "permission-proxy": "This can change where your browser sends its website requests. It can be useful for a proxy or VPN tool.",
  "clipboard-call": "The package contains code for reading copied content. A user action such as Paste can be a normal reason to use it.",
  "cookie-call": "The package contains code for reading cookies. Cookies can include details that keep you signed in.",
  "runtime-code": "The package contains code that can treat text as program instructions. Where that text comes from determines how much it matters.",
};

export const commonPermissions: Record<string, { label: string; description: string }> = {
  storage: { label: "Save settings", description: "Lets the extension save its own preferences or other data it uses." },
  activeTab: { label: "Work with the current tab", description: "Lets the extension temporarily interact with the open tab after you use it, for example by clicking its icon." },
  contextMenus: { label: "Add a right-click action", description: "Lets the extension add an item to the browser’s right-click menu." },
  notifications: { label: "Show notifications", description: "Lets the extension display notifications through the browser." },
};

const reviewFirst = new Set(["permission-proxy", "permission-debugger"]);

function optionalSitesOnly(finding: Finding) {
  return finding.id === "broad-sites" && finding.evidence.length > 0 &&
    finding.evidence.every(({ path }) => path.includes("optional host access"));
}

export function findingTitle(finding: Finding) {
  if (optionalSitesOnly(finding)) return "Can ask for access across many websites";
  if (finding.severity === "info") return finding.title.startsWith("Optional ") ? finding.title : names[finding.id] ?? finding.title;
  return names[finding.id] ?? finding.title;
}

export function findingExplanation(finding: Finding) {
  if (optionalSitesOnly(finding)) return "This access only applies if the browser grants a separate request.";
  if (finding.id === "broad-sites") return "The extension can work on a wide range of pages. Tools like dark mode, translation, and content blockers often need this.";
  const explanation = explanations[finding.id];
  return finding.severity === "info" ? `The browser can ask before granting this access. ${explanation ?? finding.summary}`
    : explanation ?? finding.summary;
}

function topic({ id }: Finding) {
  if (id === "cookie-call") return "permission-cookies";
  if (id === "clipboard-call") return "permission-clipboardRead";
  return id;
}

export function guidanceFor(report: Report) {
  const limited = report.coverage !== "Package";
  const relevant = report.findings.filter((finding) => finding.severity !== "info");
  const broad = relevant.find(({ id }) => id === "broad-sites");
  const additional = relevant.filter(({ id }) => id !== "broad-sites");
  const strong = additional.find((finding) => reviewFirst.has(finding.id) || finding.severity === "high");
  const wideAccess = broad && !optionalSitesOnly(broad);
  const first = strong ?? (wideAccess && additional.length ? additional[0] : undefined);
  const lead = first ?? broad ?? additional[0];
  const group: ReviewGroup = first ? "first" : limited ? "incomplete" : lead ? "access" : "clear";
  const optional = report.findings.filter(({ severity }) => severity === "info");
  const prioritized = lead ? [lead, ...relevant.filter((finding) => finding !== lead), ...optional] : [...optional];
  const topics = new Set<string>();
  const highlights = prioritized.filter((finding) => {
    const key = topic(finding);
    if (topics.has(key)) return false;
    topics.add(key);
    return true;
  });

  let summary = "The checks found no major concerns in the files Extsafe read.";
  let nextStep = "Keep it updated if you still use it. Remove it from your browser if you no longer need it.";
  if (lead) {
    summary = `${findingTitle(lead)}.`;
    nextStep = lead.nextStep;
    if (lead.id === "permission-proxy") nextStep = "Check whether you use this extension to set a proxy or connect to a VPN. If you don’t recognize it, check its listing in your browser’s extensions settings.";
    if (lead.id === "permission-debugger") nextStep = "Check whether you installed it to inspect or test websites. If you don’t recognize it, check its listing in your browser’s extensions settings.";
    if (topic(lead) === "permission-clipboardRead") nextStep = "Check whether the feature needs to read what you copy, such as when you ask it to paste a note.";
  }
  if (wideAccess && lead && lead !== broad) {
    summary = `${findingTitle(lead)}. It also works across many websites.`;
  } else if (broad && lead === broad) {
    nextStep = optionalSitesOnly(broad) ? "If the extension asks for this access, grant it only when you need the feature."
      : "Wide access can make sense for tools such as dark mode, translation, or content blocking. If this extension only needs a few sites, check whether your browser lets you limit its site access.";
  }
  if (limited && !lead) {
    summary = report.coverage === "Manifest only"
      ? "Extsafe could read the requested permissions. It has no script files to check."
      : "Extsafe could only check part of this extension.";
    nextStep = "Scan the full extension package if you can get it. You can still review the permissions Extsafe found here.";
  }
  return { group, summary, nextStep, highlights, limited };
}
