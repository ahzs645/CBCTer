import { packScan, type ScanInput, type LibraryScan } from './libraryScan';
export function buildScanInWorker(input: ScanInput): Promise<LibraryScan> {
  if (typeof Worker === 'undefined') return packScan(input);
  return new Promise((resolve, reject) => {
    const worker = new Worker(
      new URL('../../workers/libraryScan.worker.ts', import.meta.url),
      { type: 'module' },
    );
    worker.onerror = () => {
      worker.terminate();
      reject(new Error('Unable to store this scan. Check available memory.'));
    };
    worker.onmessage = ({ data }) => {
      worker.terminate();
      if (data.error) reject(new Error(data.error));
      else resolve(data.scan);
    };
    try {
      worker.postMessage(input);
    } catch (error) {
      worker.terminate();
      reject(error);
    }
  });
}
