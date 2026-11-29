import type { Report } from "@extsafe/report";
import type { ScanProgress } from "@extsafe/scanner";
import type { ScanMessage } from "./scan.worker";

export function scanInWorker(file: File, signal: AbortSignal, progress?: (value: ScanProgress) => void): Promise<Report> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const worker = new Worker(new URL("./scan.worker.ts", import.meta.url), { type: "module" });
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error("This file reached the 30-second scan limit."));
    }, 30_000);
    function cleanup() {
      worker.terminate();
      window.clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    }
    function abort() { cleanup(); reject(signal.reason); }
    signal.addEventListener("abort", abort, { once: true });
    worker.onmessage = ({ data }: MessageEvent<ScanMessage>) => {
      if (data.type === "progress") { progress?.(data.value); return; }
      cleanup();
      if (data.type === "error") reject(new Error(data.value));
      else resolve(data.value);
    };
    worker.onerror = () => {
      cleanup();
      reject(new Error("The scanner could not start. Try a current browser over HTTPS or localhost."));
    };
    try { worker.postMessage(file); } catch (error) { cleanup(); reject(error); }
  });
}
