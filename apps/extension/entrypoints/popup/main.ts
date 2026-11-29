import { browser } from "wxt/browser";
import { downloadJson, inventoryReport, reviewPriority, type Report } from "@extsafe/report";
import "./style.css";

const scan = document.querySelector<HTMLButtonElement>("#scan")!;
const status = document.querySelector<HTMLParagraphElement>("#status")!;
const results = document.querySelector<HTMLUListElement>("#results")!;
const toolbar = document.querySelector<HTMLDivElement>("#toolbar")!;
const filter = document.querySelector<HTMLInputElement>("#filter")!;
const exportButton = document.querySelector<HTMLButtonElement>("#export")!;
const names: Record<string, string> = { chrome: "Chrome", edge: "Edge", firefox: "Firefox" };
let reports: Report[] = [];

function render() {
  const query = filter.value.trim().toLowerCase();
  const visible = reports.filter((report) => report.name.toLowerCase().includes(query) || report.id?.toLowerCase().includes(query));
  const items = visible.map((report) => {
    const row = document.createElement("li");
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    const title = document.createElement("strong");
    title.textContent = report.name;
    const metadata = document.createElement("span");
    metadata.textContent = `v${report.version} · ${report.enabled ? "Enabled" : "Disabled"} · ${reviewPriority(report)}`;
    summary.append(title, metadata);
    details.append(summary);
    for (const key of ["required", "hosts"] as const) {
      const entry = document.createElement("p");
      const label = key === "required" ? "Reported API permissions" : "Reported website access";
      const permissions = report.access[key].join(", ");
      entry.textContent = `${label} · ${permissions || "None reported"}`;
      details.append(entry);
    }
    for (const finding of report.findings) {
      const entry = document.createElement("p");
      entry.textContent = `${finding.title}. ${finding.summary}`;
      details.append(entry);
    }
    for (const note of report.notes) {
      const entry = document.createElement("p");
      entry.className = "note";
      entry.textContent = note;
      details.append(entry);
    }
    row.append(details);
    return row;
  });
  results.replaceChildren(...items);
  if (reports.length) {
    const count = visible.length === reports.length ? visible.length.toString() : `${visible.length} of ${reports.length}`;
    status.textContent = `${count} installed ${visible.length === 1 && visible.length === reports.length ? "extension" : "extensions"}`;
  }
}

scan.addEventListener("click", async () => {
  scan.disabled = true;
  status.textContent = "Reading this browser profile…";
  try {
    const granted = await browser.permissions.request({ permissions: ["management"] });
    if (!granted) {
      status.textContent = "Inventory permission was declined. Select Review installed extensions to try again.";
      return;
    }
    const items = await browser.management.getAll();
    reports = items
      .filter((item) => item.type === "extension" && item.id !== browser.runtime.id)
      .map((item) => inventoryReport(item, names[import.meta.env.BROWSER] ?? "Browser"))
      .sort((first, second) => first.name.localeCompare(second.name));
    toolbar.hidden = reports.length === 0;
    status.textContent = reports.length ? "" : "No other extensions were reported in this profile.";
    render();
  } catch {
    reports = [];
    toolbar.hidden = true;
    results.replaceChildren();
    status.textContent = "This browser could not return installed extensions. Try again or scan a package with the Extsafe website.";
  } finally {
    scan.disabled = false;
  }
});

browser.permissions.onRemoved.addListener(({ permissions }) => {
  if (!permissions?.includes("management")) return;
  reports = [];
  toolbar.hidden = true;
  results.replaceChildren();
  status.textContent = "Inventory permission was removed.";
});

filter.addEventListener("input", render);
exportButton.addEventListener("click", () => downloadJson(reports, "extsafe-inventory.json"));
