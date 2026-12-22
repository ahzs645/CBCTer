import { useSyncExternalStore } from 'react';

/**
 * The page the viewer is embedded in, once it has sent a scan.
 *
 * Everything here is optional for the host. One that only sends a scan folder
 * (protocol 1 as first published) gets the plain viewer; one that adds
 * `host: { name, save, close }` to that message also gets reviewed cases back
 * and is told when the person is done.
 *
 *   viewer → host  { type: 'cbcter:opened', protocol: 1 }
 *   viewer → host  { type: 'cbcter:error', protocol: 1, message }
 *   viewer → host  { type: 'cbcter:save', protocol: 1, id, file, teeth }
 *   host → viewer  { type: 'cbcter:save-result', protocol: 1, id, ok, message? }
 *   viewer → host  { type: 'cbcter:close', protocol: 1 }
 */
export const OPENED_MESSAGE = 'cbcter:opened';
export const ERROR_MESSAGE = 'cbcter:error';
export const SAVE_MESSAGE = 'cbcter:save';
export const SAVE_RESULT_MESSAGE = 'cbcter:save-result';
export const CLOSE_MESSAGE = 'cbcter:close';

const SAVE_TIMEOUT_MS = 120_000;

export interface EmbeddedHost {
  /** Shown to the person, e.g. "Mere" in "Save to Mere". */
  name: string;
  canSave: boolean;
  canClose: boolean;
  target: Window;
  origin: string;
}

let host: EmbeddedHost | null = null;
const listeners = new Set<() => void>();

export function setEmbeddedHost(next: EmbeddedHost | null) {
  host = next;
  listeners.forEach((listener) => listener());
}

export const getEmbeddedHost = () => host;

export function useEmbeddedHost(): EmbeddedHost | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getEmbeddedHost,
    () => null,
  );
}

/** The `host` part of a scan message, read without trusting its shape. */
export function readHost(
  data: unknown,
  target: Window,
  origin: string,
): EmbeddedHost {
  const value = (data as { host?: unknown } | null)?.host;
  const info = (value && typeof value === 'object' ? value : {}) as Record<
    string,
    unknown
  >;
  return {
    name:
      typeof info.name === 'string' && info.name.trim()
        ? info.name.trim().slice(0, 40)
        : '',
    canSave: info.save === true,
    canClose: info.close === true,
    target,
    origin,
  };
}

export function tellHost(type: string, detail: Record<string, unknown> = {}) {
  host?.target.postMessage({ ...detail, type, protocol: 1 }, host.origin);
}

/** Hand a reviewed case to the host; resolves once the host has stored it. */
export function saveToHost(
  file: File,
  detail: { teeth: number },
  { win = window, timeoutMs = SAVE_TIMEOUT_MS } = {},
): Promise<void> {
  const current = host;
  if (!current?.canSave)
    return Promise.reject(new Error('Nowhere to save this case.'));
  const id = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const finish = (error?: Error) => {
      win.removeEventListener('message', onMessage);
      win.clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    };
    const onMessage = (event: MessageEvent) => {
      if (event.source !== current.target || event.origin !== current.origin)
        return;
      const data = event.data as Record<string, unknown> | null;
      if (data?.type !== SAVE_RESULT_MESSAGE || data.id !== id) return;
      finish(
        data.ok === true
          ? undefined
          : new Error(
              typeof data.message === 'string' && data.message
                ? data.message
                : 'The case was not saved.',
            ),
      );
    };
    const timer = win.setTimeout(
      () => finish(new Error('No answer about the saved case.')),
      timeoutMs,
    );
    win.addEventListener('message', onMessage);
    tellHost(SAVE_MESSAGE, { id, file, ...detail });
  });
}
