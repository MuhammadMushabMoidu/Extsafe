import { scanFile, type ScanProgress } from "@extsafe/scanner";
import type { Report } from "@extsafe/report";

export type ScanMessage =
  | { type: "progress"; value: ScanProgress }
  | { type: "report"; value: Report }
  | { type: "error"; value: string };

self.onmessage = async (event: MessageEvent<File>) => {
  function send(message: ScanMessage) {
    self.postMessage(message);
  }
  try {
    const report = await scanFile(event.data, (value) => send({ type: "progress", value }));
    send({ type: "report", value: report });
  } catch (error) {
    send({ type: "error", value: error instanceof Error ? error.message : "The package could not be scanned." });
  }
};
