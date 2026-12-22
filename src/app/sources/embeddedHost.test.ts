import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  readHost,
  SAVE_MESSAGE,
  SAVE_RESULT_MESSAGE,
  saveToHost,
  setEmbeddedHost,
} from './embeddedHost';

function setup() {
  const listeners = new Set<(event: MessageEvent) => void>();
  const win = {
    addEventListener: (_: string, fn: (event: MessageEvent) => void) =>
      listeners.add(fn),
    removeEventListener: (_: string, fn: (event: MessageEvent) => void) =>
      listeners.delete(fn),
    setTimeout,
    clearTimeout,
  } as unknown as Window & typeof globalThis;
  const target = { postMessage: vi.fn() } as unknown as Window;
  const reply = (data: unknown, origin = 'https://mere.example') =>
    [...listeners].forEach((fn) =>
      fn({ source: target, origin, data } as MessageEvent),
    );
  return { win, target, reply };
}
afterEach(() => setEmbeddedHost(null));

describe('embedding page', () => {
  it('offers nothing the page did not ask for', () => {
    const { target } = setup();
    expect(readHost({ entries: [] }, target, 'https://a')).toMatchObject({
      name: '',
      canSave: false,
      canClose: false,
    });
    expect(
      readHost({ host: { name: ' Mere ', save: true, close: 'yes' } }, target, 'https://a'),
    ).toMatchObject({ name: 'Mere', canSave: true, canClose: false });
  });

  it('resolves only on the matching answer from the same page', async () => {
    const { win, target, reply } = setup();
    setEmbeddedHost(
      readHost({ host: { name: 'Mere', save: true } }, target, 'https://mere.example'),
    );
    const done = vi.fn();
    const saving = saveToHost(new File(['x'], 'a.cbct.zip'), { teeth: 3 }, { win }).then(done);
    const [message, origin] = vi.mocked(target.postMessage).mock.calls[0] as unknown as [
      { type: string; id: string; teeth: number },
      string,
    ];
    expect(message).toMatchObject({ type: SAVE_MESSAGE, teeth: 3 });
    expect(origin).toBe('https://mere.example');
    reply({ type: SAVE_RESULT_MESSAGE, id: message.id, ok: true }, 'https://evil.example');
    reply({ type: SAVE_RESULT_MESSAGE, id: 'other', ok: true });
    await Promise.resolve();
    expect(done).not.toHaveBeenCalled();
    reply({ type: SAVE_RESULT_MESSAGE, id: message.id, ok: true });
    await saving;
  });

  it('reports why the page could not store it', async () => {
    const { win, target, reply } = setup();
    setEmbeddedHost(readHost({ host: { save: true } }, target, 'https://mere.example'));
    const saving = saveToHost(new File(['x'], 'a'), { teeth: 0 }, { win });
    const { id } = vi.mocked(target.postMessage).mock.calls[0][0] as { id: string };
    reply({ type: SAVE_RESULT_MESSAGE, id, ok: false, message: 'Device is full' });
    await expect(saving).rejects.toThrow('Device is full');
  });
});
