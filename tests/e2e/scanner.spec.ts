import { expect, test } from "@playwright/test";
import { BlobWriter, TextReader, ZipWriter } from "@zip.js/zip.js";

test("scans the bundled sample locally, reveals evidence, exports and keeps a report", async ({ page }) => {
  const outbound: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    const onHttp = url.protocol === "http:" || url.protocol === "https:";
    if (onHttp && (url.origin !== "http://127.0.0.1:4187" || request.method() !== "GET")) {
      outbound.push(`${request.method()} ${request.url()}`);
    }
  });
  await page.goto("./");
  await expect(page.getByRole("heading", { name: "Know what you’re installing." })).toBeVisible();
  await expect(page.getByRole("link", { name: "Developed by Muhammad Mushab Moidu" })).toHaveAttribute("href", "https://github.com/MuhammadMushabMoidu");
  await expect(page.getByRole("banner").locator("svg, img")).toHaveCount(0);
  await page.getByRole("button", { name: "Try a sample" }).click();
  await expect(page.getByRole("heading", { name: "Tab Notes" })).toBeVisible();
  await expect(page.getByText("Review first", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "What you can do" })).toBeVisible();
  await expect(page.getByText("2 of 2", { exact: true })).toBeVisible();
  await expect(page.getByText("notes.js:3", { exact: true })).toBeHidden();
  await page.locator('summary[aria-label="Show evidence for Contains code that reads what you copied"]').click();
  await expect(page.getByText("notes.js:3", { exact: true })).toBeVisible();
  await page.getByText("Everyday permissions", { exact: true }).click();
  await expect(page.getByText("Save settings", { exact: true })).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export JSON" }).click();
  expect((await download).suggestedFilename()).toBe("extsafe-Tab-Notes.json");
  await page.getByRole("button", { name: "Save to history" }).click();
  await page.getByRole("link", { name: "History", exact: true }).click();
  await expect(page.getByRole("button", { name: "Open Tab Notes 2.4.1" })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Open Tab Notes 2.4.1" }).click();
  await expect(page.getByRole("heading", { name: "Tab Notes" })).toBeVisible();
  expect(outbound).toEqual([]);
});

test("reports invalid input and compares two explicitly selected versions", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Extension file", exact: true }).click();
  const input = page.getByLabel("Extension file");
  await input.setInputFiles({ name: "bad.json", mimeType: "application/json", buffer: Buffer.from("{") });
  await expect(page.getByRole("alert")).toContainText("invalid JSON");
  const upload = (version: string, permissions: string[]) => input.setInputFiles({
    name: "manifest.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ name: "Version Fixture", version, manifest_version: 3, permissions })),
  });
  await upload("1.0", ["storage"]);
  await expect(page.getByText("Not fully checked", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Save to history" }).click();
  await page.getByRole("button", { name: "New scan" }).click();
  await upload("2.0", ["storage", "history"]);
  await expect(page.getByRole("heading", { name: "Compare permissions" })).toBeVisible();
  await page.getByLabel("Earlier report").selectOption({ index: 1 });
  await expect(page.getByText("Added", { exact: true })).toBeVisible();
  await expect(page.locator(".compare-results code")).toHaveText("history");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("cancels a scan and returns keyboard focus to file selection", async ({ page }) => {
  let release!: () => void;
  const waitForRelease = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/assets/scan.worker-*.js", async (route) => {
    await waitForRelease;
    await route.continue().catch(() => {});
  });
  await page.goto("./");
  try {
    await page.getByRole("button", { name: "Extension file", exact: true }).click();
    await page.getByRole("button", { name: "Try a sample" }).click();
    await page.getByRole("button", { name: "Cancel scan" }).click();
    await expect(page.getByRole("button", { name: "Choose file" })).toBeFocused();
    await expect(page.getByRole("status")).toHaveText("Scan canceled.");
  } finally {
    release();
  }
});

test("guides beginners and scans a Firefox listing from its official package", async ({ page }) => {
  await page.route("**/downloads/manifest.json", (route) => route.fulfill({
    json: { files: ["Extsafe-Windows-x64.exe", "Extsafe-macOS-Linux.zip", "Extsafe-Linux-x64.zip"] },
  }));
  await page.goto("./");
  const link = page.getByLabel("Paste the extension’s store link");
  const chromeListing = "https://chromewebstore.google.com/detail/test/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  await link.fill(chromeListing);
  await page.getByRole("button", { name: "Extension file", exact: true }).click();
  await expect(link).toBeHidden();
  await expect(page.getByRole("button", { name: "Choose file" })).toBeVisible();
  await page.getByText("How do I get an extension file?").click();
  await expect(page.getByText("Save Link As", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Store link", exact: true }).click();
  await expect(link).toHaveValue(chromeListing);
  await page.getByRole("button", { name: "Check link" }).click();
  await expect(page.getByText(/Chrome listings do not provide a file/)).toBeVisible();
  await page.getByRole("link", { name: "Desktop tool", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Scan installed extensions." })).toBeVisible();
  await page.getByLabel("Your computer").selectOption("windows-x64");
  await expect(page.getByRole("link", { name: "Download Extsafe" })).toHaveAttribute("href", "./downloads/Extsafe-Windows-x64.exe");
  await expect(page.getByText(/Double-click Extsafe-Windows-x64\.exe/)).toBeVisible();
  await page.getByLabel("Your computer").selectOption({ label: "Linux · Recommended" });
  await expect(page.getByRole("link", { name: "Download Extsafe" })).toHaveAttribute("href", "./downloads/Extsafe-macOS-Linux.zip");
  await expect(page.getByRole("heading", { name: "Run on Linux" })).toBeVisible();
  await expect(page.getByText("sh start.sh", { exact: true })).toBeVisible();
  await expect(page.getByText(/to save Extsafe-macOS-Linux\.zip/)).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        async writeText(text: string) {
          if (sessionStorage.getItem("test-clipboard-blocked")) throw new Error("Clipboard access denied");
          sessionStorage.setItem("test-clipboard-text", text);
        },
      },
    });
  });
  const copy = page.getByRole("button", { name: "Copy command" });
  await copy.click();
  await expect(page.getByRole("status").filter({ hasText: "Command copied." })).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem("test-clipboard-text"))).toBe("sh start.sh");
  await page.evaluate(() => sessionStorage.setItem("test-clipboard-blocked", "true"));
  await copy.click();
  await expect(page.getByText(/Select and copy the command above/)).toBeVisible();
  await page.getByLabel("Your computer").selectOption({ label: "Linux · Intel or AMD" });
  await expect(page.getByRole("link", { name: "Download Extsafe" })).toHaveAttribute("href", "./downloads/Extsafe-Linux-x64.zip");
  await expect(page.getByText(/to save Extsafe-Linux-x64\.zip/)).toBeVisible();
  await expect(page.getByText(/Select and copy the command above/)).toBeHidden();
  await expect(page.getByText("sh start.sh", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Scanner", exact: true }).click();

  const writer = new ZipWriter(new BlobWriter(), { useWebWorkers: false });
  await writer.add("manifest.json", new TextReader(JSON.stringify({ manifest_version: 3, name: "Store Fixture", version: "1.0" })));
  const xpi = Buffer.from(await (await writer.close()).arrayBuffer());
  const host = "https://addons.mozilla.org";
  const packageUrl = `${host}/firefox/downloads/file/1234/store_fixture.xpi`;
  await page.route(`${host}/api/v5/addons/addon/store-fixture/`, (route) => route.fulfill({
    json: { current_version: { file: { url: packageUrl } } },
    headers: { "Access-Control-Allow-Origin": "*" },
  }));
  await page.route(packageUrl, (route) => route.fulfill({
    body: xpi, contentType: "application/x-xpinstall", headers: { "Access-Control-Allow-Origin": "*" },
  }));
  await link.fill(`${host}/en-US/firefox/addon/store-fixture/`);
  await page.getByRole("button", { name: "Check link" }).click();
  await expect(page.getByRole("heading", { name: "Store Fixture" })).toBeVisible();
});
