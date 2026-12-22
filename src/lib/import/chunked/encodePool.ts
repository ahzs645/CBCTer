import { encodeScanBlock } from './codec';

export type EncodeBlock = typeof encodeScanBlock;

/**
 * Encodes blocks on several threads: coding is nearly all the work of writing
 * a scan, and blocks do not depend on each other. Without workers it runs in
 * place.
 */
export function createEncodePool(): {
  encode: EncodeBlock;
  dispose: () => void;
} {
  const size = Math.min(
    4,
    (globalThis.navigator?.hardwareConcurrency ?? 2) - 1,
  );
  if (typeof Worker === 'undefined' || size < 2)
    return { encode: encodeScanBlock, dispose: () => undefined };
  type Result = Awaited<ReturnType<EncodeBlock>>;
  const waiting = new Map<
    number,
    { resolve: (value: Result) => void; reject: (error: Error) => void }
  >();
  const fail = (message: string) => {
    for (const { reject } of waiting.values()) reject(new Error(message));
    waiting.clear();
  };
  const workers = Array.from({ length: size }, () => {
    const worker = new Worker(
      new URL('../../../workers/blockEncode.worker.ts', import.meta.url),
      { type: 'module' },
    );
    worker.onmessage = ({ data }) => {
      const call = waiting.get(data.id);
      waiting.delete(data.id);
      if (data.error) call?.reject(new Error(data.error));
      else call?.resolve(data.result);
    };
    worker.onerror = (event) =>
      fail(event.message || 'Block encoding worker failed.');
    return worker;
  });
  let next = 0;
  return {
    encode: (words, shape, { dtype, paddingValue, rounding }) =>
      new Promise((resolve, reject) => {
        const id = next++;
        waiting.set(id, { resolve, reject });
        workers[id % size].postMessage({
          id,
          args: [words, shape, { dtype, paddingValue, rounding }],
        });
      }),
    dispose: () => {
      for (const worker of workers) worker.terminate();
      fail('Encoding was stopped.');
    },
  };
}

/** Runs `task`s side by side, a few at a time, and hands results over in order. */
export function inOrder<T>(limit: number, onResult: (value: T) => void) {
  const running: Promise<T>[] = [];
  const settle = async () => onResult(await running.shift()!);
  return {
    async add(task: Promise<T>) {
      // Awaited later; without this an early failure counts as unhandled.
      task.catch(() => undefined);
      running.push(task);
      if (running.length >= limit) await settle();
    },
    async finish() {
      while (running.length) await settle();
    },
  };
}
