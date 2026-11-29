import { describe, expect, it } from "vitest";
import { BlobWriter, TextReader, ZipWriter } from "@zip.js/zip.js";
import { compareAccess, inventoryReport, reviewPriority } from "@extsafe/report";
import { scanFile } from "@extsafe/scanner";

const manifest = { name: "Test Notes", version: "1.0", manifest_version: 3 };

async function zip(entries: Record<string, string>) {
  const writer = new ZipWriter(new BlobWriter(), { useWebWorkers: false, useCompressionStream: true });
  for (const [path, content] of Object.entries(entries)) await writer.add(path, new TextReader(content));
  return writer.close();
}

describe("package scanner", () => {
  it("preserves manifest-only limits and distinguishes optional permissions", async () => {
    const file = new File([JSON.stringify({ ...manifest, manifest_version: 2, permissions: ["https://notes.example/*", "storage"], optional_permissions: ["history"] })], "manifest.json");
    const report = await scanFile(file);
    expect(report.coverage).toBe("Manifest only");
    expect(report.access.hosts).toEqual(["https://notes.example/*"]);
    expect(report.access.optional).toEqual(["history"]);
    expect(report.findings).toMatchObject([{ severity: "info" }]);
    expect(reviewPriority(report)).toBe("Limited evidence");
  });

  it.each(["zip", "xpi", "crx"])("scans %s containers and ignores JavaScript comments", async (format) => {
    const payload = await zip({
      "manifest.json": JSON.stringify(manifest),
      "background.js": "/* navigator.clipboard.readText(); eval('sample'); */\nfetch('https://example.com/');",
      "content.js": "async function paste() { return navigator.clipboard.readText(); }",
    });
    const parts: BlobPart[] = [payload];
    if (format === "crx") parts.unshift(Uint8Array.of(67, 114, 50, 52, 3, 0, 0, 0, 0, 0, 0, 0));
    const result = await scanFile(new File(parts, `sample.${format}`));
    expect(result.coverage).toBe("Package");
    expect(result.files).toEqual({ total: 2, scanned: 2 });
    expect(result.findings.map(({ id }) => id)).toEqual(["clipboard-call"]);
    expect(result.findings[0].evidence[0]).toEqual({ path: "content.js", line: 1, detail: "navigator.clipboard.readText" });
    expect(result.digest).toMatch(/^[a-f0-9]{64}$/);
  });

  it("labels incomplete script coverage", async () => {
    const payload = await zip({
      "nested/manifest.json": JSON.stringify({ ...manifest, background: { service_worker: "missing.js" } }),
      "nested/broken.js": "function {",
    });
    const result = await scanFile(new File([payload], "sample.zip"));
    expect(result.coverage).toBe("Partial package");
    expect(reviewPriority(result)).toBe("Limited evidence");
    expect(result.notes.join(" ")).toContain("missing from the archive");
  });

  it("rejects invalid input and file size before parsing", async () => {
    await expect(scanFile(new File(["{"], "manifest.json"))).rejects.toThrow("invalid JSON");
    await expect(scanFile(new File(["ordinary text"], "hello.zip"))).rejects.toThrow("recognized");
    await expect(scanFile(new File([new Uint8Array(20 * 1024 * 1024 + 1)], "large.zip"))).rejects.toThrow("20 MiB");
  });

  it("labels packages with malformed permission fields as partial", async () => {
    const payload = await zip({ "manifest.json": JSON.stringify({ ...manifest, permissions: "history" }) });
    const report = await scanFile(new File([payload], "sample.zip"));
    expect(report.coverage).toBe("Partial package");
    expect(reviewPriority(report)).toBe("Limited evidence");
  });
});

it("compares permission changes without treating absent inventory fields as verified", () => {
  const base = { id: "fixture", name: "Fixture", version: "1", enabled: true };
  const before = inventoryReport({ ...base, permissions: ["storage"] }, "Chrome");
  const after = inventoryReport({ ...base, version: "2", permissions: ["history"] }, "Chrome");
  expect(before.notes.join(" ")).toContain("did not return the list of site permissions");
  expect(compareAccess(before, after)).toEqual([{ label: "Required permissions", added: ["history"], removed: ["storage"] }]);
});
