/// <reference lib="webworker" />
import {
  alignScans,
  type ScanAlignment,
  type ScanGrid,
} from "../lib/registration/alignScans";

export interface AlignRequest {
  fixed: ScanGrid;
  moving: ScanGrid;
}

export type AlignResponse =
  | { type: "progress"; part: number }
  | { type: "result"; alignment: ScanAlignment }
  | { type: "error"; message: string };

self.onmessage = (event: MessageEvent<AlignRequest>) => {
  const post = (message: AlignResponse) =>
    (self as DedicatedWorkerGlobalScope).postMessage(message);
  try {
    const { fixed, moving } = event.data;
    const alignment = alignScans(fixed, moving, (part) =>
      post({ type: "progress", part }),
    );
    post({ type: "result", alignment });
  } catch (error) {
    post({
      type: "error",
      message: error instanceof Error ? error.message : String(error),
    });
  }
};
