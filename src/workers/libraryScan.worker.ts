import { packScan, type ScanInput } from '../lib/project/libraryScan';
self.onmessage = async ({ data }: MessageEvent<ScanInput>) => {
  try {
    self.postMessage({ scan: await packScan(data) });
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
