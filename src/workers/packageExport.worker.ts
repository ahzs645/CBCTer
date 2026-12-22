import { packScans, type ExportScansRequest } from '../lib/import/exportScans';
self.onmessage = ({ data }: MessageEvent<ExportScansRequest>) => {
  void packScans(data, (progress) => postMessage({ progress })).then(
    (result) => postMessage(result),
    (error) =>
      postMessage({
        error: error instanceof Error ? error.message : String(error),
      }),
  );
};
