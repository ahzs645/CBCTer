import { encodeScanBlock } from '../lib/import/chunked/codec';

self.onmessage = ({
  data: { id, args },
}: MessageEvent<{ id: number; args: Parameters<typeof encodeScanBlock> }>) => {
  void encodeScanBlock(...args).then(
    (result) => postMessage({ id, result }),
    (error) => postMessage({ id, error: String(error) }),
  );
};
