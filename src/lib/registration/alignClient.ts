import type {
  AlignRequest,
  AlignResponse,
} from "../../workers/alignScans.worker";
import type { ScanAlignment, ScanGrid } from "./alignScans";

/** `alignScans` in a Web Worker; it takes several seconds. */
export function alignScansInWorker(
  fixed: ScanGrid,
  moving: ScanGrid,
  onProgress?: (part: number) => void,
): Promise<ScanAlignment> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(
      new URL("../../workers/alignScans.worker.ts", import.meta.url),
      { type: "module" },
    );
    worker.onmessage = ({ data }: MessageEvent<AlignResponse>) => {
      if (data.type === "progress") {
        onProgress?.(data.part);
        return;
      }
      worker.terminate();
      if (data.type === "result") resolve(data.alignment);
      else reject(new Error(data.message));
    };
    worker.onerror = (event) => {
      worker.terminate();
      reject(new Error(event.message || "The scans could not be lined up."));
    };
    worker.postMessage({ fixed, moving } satisfies AlignRequest);
  });
}
