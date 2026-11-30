import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { Uint8ArrayReader, Uint8ArrayWriter, ZipWriter } from "@zip.js/zip.js";

const exec = promisify(execFile);
const project = fileURLToPath(new URL("..", import.meta.url));
const desktop = join(project, "apps", "desktop");
const web = join(project, "apps", "web");
const dist = join(web, "dist");
const embedded = join(desktop, "web");
const staging = await mkdtemp(join(tmpdir(), "extsafe-release-"));
const downloadDirectories = [join(web, "public", "downloads"), join(dist, "downloads")];
const unixBundleName = "Extsafe-macOS-Linux.zip";
const unixLauncher = (await readFile(join(desktop, "start.sh"), "utf8")).replace(/\r\n/g, "\n");
const targets = [
  ["windows", "amd64", "Extsafe-Windows-x64.exe"],
  ["windows", "arm64", "Extsafe-Windows-arm64.exe"],
  ["darwin", "arm64", "Extsafe-macOS-arm64.zip"],
  ["darwin", "amd64", "Extsafe-macOS-x64.zip"],
  ["linux", "amd64", "Extsafe-Linux-x64.zip"],
  ["linux", "arm64", "Extsafe-Linux-arm64.zip"],
];

async function executableZip(data) {
  const writer = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false });
  await writer.add("start.sh", new Uint8ArrayReader(Buffer.from(unixLauncher)), { unixMode: 0o100755 });
  await writer.add("extsafe", new Uint8ArrayReader(data), { unixMode: 0o100755 });
  return writer.close();
}

async function publish(name, output) {
  for (const directory of downloadDirectories) {
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, name), output);
  }
  console.log(`${name} (${(output.length / 1024 / 1024).toFixed(1)} MiB)`);
}

async function publishUnixBundle() {
  const writer = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false });
  await writer.add("Extsafe/start.sh", new Uint8ArrayReader(Buffer.from(unixLauncher)), { unixMode: 0o100755 });
  for (const [platform, arch, name] of targets) {
    if (platform === "windows") continue;
    const system = platform === "darwin" ? "macos" : "linux";
    const cpu = arch === "amd64" ? "x64" : arch;
    const executable = await readFile(join(staging, name.slice(0, -4)));
    await writer.add(`Extsafe/extsafe-${system}-${cpu}`, new Uint8ArrayReader(executable), { unixMode: 0o100755 });
  }
  await publish(unixBundleName, await writer.close());
}

async function compile([platform, arch, name]) {
  const archive = name.endsWith(".zip");
  const file = join(staging, archive ? name.slice(0, -4) : name);
  await exec(process.env.EXTSAFE_GO || "go", ["build", "-trimpath", "-ldflags=-s -w", "-o", file, "."], {
    cwd: desktop,
    env: { ...process.env, GOOS: platform, GOARCH: arch, CGO_ENABLED: "0" },
  });
  const executable = await readFile(file);
  const output = archive ? await executableZip(executable) : executable;
  await publish(name, output);
}

try {
  const assets = resolve(embedded, "assets");
  if (dirname(assets) !== resolve(embedded)) throw new Error("Invalid embedded assets directory");
  await mkdir(embedded, { recursive: true });
  await cp(join(dist, "index.html"), join(embedded, "index.html"));
  await cp(join(dist, "mark.svg"), join(embedded, "mark.svg"));
  await rm(assets, { recursive: true, force: true });
  await cp(join(dist, "assets"), assets, { recursive: true });
  // Keep compiler memory bounded on development machines.
  for (let index = 0; index < targets.length; index += 2) {
    const results = await Promise.allSettled(targets.slice(index, index + 2).map(compile));
    const failure = results.find((result) => result.status === "rejected");
    if (failure) throw failure.reason;
  }
  await publishUnixBundle();
  const manifest = JSON.stringify({ files: [...targets.map(([, , name]) => name), unixBundleName] }) + "\n";
  for (const directory of downloadDirectories) {
    await writeFile(join(directory, "manifest.json"), manifest);
  }
} finally {
  if (dirname(resolve(staging)) === resolve(tmpdir()) && staging.startsWith(join(tmpdir(), "extsafe-release-"))) {
    await rm(staging, { recursive: true, force: true });
  }
}
