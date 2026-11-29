import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { chromium } from "@playwright/test";
import { TextReader, Uint8ArrayWriter, ZipWriter } from "@zip.js/zip.js";

const temporary = await mkdtemp(join(tmpdir(), "extsafe-test-profile-"));
const executable = process.env.EXTSAFE_DESKTOP_BINARY || resolve("apps/web/public/downloads/Extsafe-Windows-x64.exe");
const environment = { ...process.env, LOCALAPPDATA: join(temporary, "local"), APPDATA: join(temporary, "roaming"),
  XDG_CONFIG_HOME: join(temporary, ".config"), HOME: temporary };
const chrome = process.platform === "win32" ? join(environment.LOCALAPPDATA, "Google", "Chrome", "User Data")
  : process.platform === "darwin" ? join(temporary, "Library", "Application Support", "Google", "Chrome")
    : join(environment.XDG_CONFIG_HOME, "google-chrome");
const firefox = process.platform === "win32" ? join(environment.APPDATA, "Mozilla", "Firefox", "Profiles")
  : process.platform === "darwin" ? join(temporary, "Library", "Application Support", "Firefox", "Profiles")
    : join(temporary, ".mozilla", "firefox");
let child;
let browser;

try {
  if (process.platform === "win32") {
    const edge = join(environment.LOCALAPPDATA, "Microsoft", "Edge", "User Data", "Default");
    await mkdir(edge, { recursive: true });
    await writeFile(join(edge, "Preferences"), "{}");
  }
  const extension = join(chrome, "Default", "Extensions", "a".repeat(32), "1.0_0");
  await mkdir(extension, { recursive: true });
  await writeFile(join(extension, "manifest.json"), JSON.stringify({
    manifest_version: 3, name: "Local Chrome Fixture", version: "1.0", permissions: ["storage"],
  }));
  await writeFile(join(extension, "notes.js"), "async function paste() { return navigator.clipboard.readText(); }");
  const wide = join(chrome, "Default", "Extensions", "b".repeat(32), "1.0_0");
  await mkdir(wide, { recursive: true });
  await writeFile(join(wide, "manifest.json"), JSON.stringify({
    manifest_version: 3, name: "Wide Website Fixture", version: "1.0",
    content_scripts: [{ matches: ["<all_urls>"], js: ["content.js"] }],
  }));
  await writeFile(join(wide, "content.js"), "const fixture = true;");
  const proxy = join(chrome, "Default", "Extensions", "c".repeat(32), "1.0_0");
  await mkdir(proxy, { recursive: true });
  await writeFile(join(proxy, "manifest.json"), JSON.stringify({
    manifest_version: 3, name: "Proxy Fixture", version: "1.0", permissions: ["proxy"],
  }));
  const xpiFolder = join(firefox, "fixture.default", "extensions");
  await mkdir(xpiFolder, { recursive: true });
  const writer = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false });
  await writer.add("manifest.json", new TextReader(JSON.stringify({ manifest_version: 3, name: "Local Firefox Fixture", version: "1.0" })));
  await writeFile(join(xpiFolder, "fixture@extsafe.local.xpi"), await writer.close());
  await writeFile(join(xpiFolder, "bad@extsafe.local.xpi"), "fixture that cannot be scanned");

  child = spawn(executable, ["--no-open"], { env: environment, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  const url = await new Promise((resolveUrl, reject) => {
    const timeout = setTimeout(() => reject(new Error("The desktop tool did not start.")), 10_000);
    let text = "";
    child.once("error", (error) => { clearTimeout(timeout); reject(error); });
    child.stdout.on("data", (chunk) => {
      text += chunk;
      const match = text.match(/http:\/\/127\.0\.0\.1:\d+\/#desktop\/[a-f0-9]{64}/);
      if (match) { clearTimeout(timeout); resolveUrl(match[0]); }
    });
  });
  const origin = new URL(url).origin;
  const unauthorized = await fetch(`${origin}/__extsafe/session`);
  assert.equal(unauthorized.status, 401);
  browser = await chromium.launch();
  const page = await browser.newPage({ acceptDownloads: true });
  const external = [];
  page.on("request", (request) => {
    const target = new URL(request.url());
    if (target.protocol.startsWith("http") && target.origin !== origin) external.push(target.origin);
  });
  await page.goto(url);
  await page.getByText("4 scanned · 1 skipped", { exact: true }).waitFor();
  await page.getByText(/^Browsers detected/).click();
  if (process.platform === "win32") {
    const edge = page.getByText("Edge", { exact: true }).locator("..");
    assert.match(await edge.innerText(), /1 profile · 0 extension files queued/);
  }
  await page.getByText("Firefox", { exact: true }).waitFor();
  assert.equal(new URL(page.url()).hash, "#desktop");
  assert.equal(await page.getByRole("button", { name: "Review first 1" }).getAttribute("aria-pressed"), "true");
  await page.getByText("Can change how your browser connects.", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Open Wide Website Fixture" }).count(), 0);
  await page.getByRole("button", { name: "Check access 2" }).click();
  await page.getByText("Works across many websites.", { exact: true }).waitFor();
  const openReport = page.getByRole("button", { name: "Open Local Chrome Fixture" });
  await openReport.click();
  await page.getByRole("heading", { name: "Contains code that reads what you copied" }).waitFor();
  assert.equal(await page.getByText("notes.js:1", { exact: true }).isVisible(), false);
  await page.locator('summary[aria-label="Show evidence for Contains code that reads what you copied"]').click();
  await page.getByText("notes.js:1", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Back to scan results" }).click();
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Open Local Chrome Fixture");
  assert.equal(await page.getByRole("button", { name: "Check access 2" }).getAttribute("aria-pressed"), "true");
  await page.getByRole("button", { name: "Not fully checked 1" }).click();
  await page.getByText("Unreadable extension file", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Open Proxy Fixture" }).count(), 0);
  await page.getByRole("button", { name: "No major concerns 1" }).click();
  await page.getByRole("button", { name: "Open Local Firefox Fixture" }).waitFor();
  const exported = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export results" }).click();
  assert.equal((await exported).suggestedFilename(), "extsafe-desktop-reports.json");
  await page.getByRole("button", { name: "Finish and close tool" }).click();
  await page.getByText(/Desktop tool closed/).waitFor();
  if (child.exitCode === null) await once(child, "exit", { signal: AbortSignal.timeout(5000) });
  assert.equal(child.exitCode, 0);
  assert.deepEqual(external, []);
  console.log("Native tool grouped Chrome and Firefox scan results, opened evidence, restored the filter, exported reports, and shut down.");
} finally {
  if (child?.exitCode === null) child.kill();
  await browser?.close();
  if (dirname(resolve(temporary)) === resolve(tmpdir()) && temporary.startsWith(join(tmpdir(), "extsafe-test-profile-"))) {
    await rm(temporary, { recursive: true, force: true });
  }
}
