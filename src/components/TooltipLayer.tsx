import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const FIRST_MS = 350;
/** Moving along a toolbar shows the next label at once. */
const WARM_MS = 600;

/**
 * Shows the `title` of whatever the mouse rests on (or the keyboard is on) as
 * a small label, sooner than the browser does. Controls only set `title`;
 * while the label is up the attribute is put aside so the browser does not
 * show its own as well.
 */
export function TooltipLayer() {
  const [tip, setTip] = useState<{ text: string; box: DOMRect } | null>(null);
  const label = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let target: Element | null = null;
    let text = '';
    let timer = 0;
    let hiddenAt = 0;
    let shown = false;
    const clear = () => {
      window.clearTimeout(timer);
      if (target && text && !target.hasAttribute('title'))
        target.setAttribute('title', text);
      if (shown) hiddenAt = performance.now();
      shown = false;
      target = null;
      setTip(null);
    };
    const aim = (node: EventTarget | null) => {
      const next =
        node instanceof Element && node.tagName !== 'IFRAME'
          ? node.closest('[title]')
          : null;
      // Still inside the element whose title is put aside.
      if (target && node instanceof Element && target.contains(node) && (!next || next === target))
        return;
      clear();
      if (!next || !next.getAttribute('title')) return;
      target = next;
      text = next.getAttribute('title')!;
      next.removeAttribute('title');
      const wait = performance.now() - hiddenAt < WARM_MS ? 0 : FIRST_MS;
      timer = window.setTimeout(() => {
        if (!target?.isConnected) return clear();
        shown = true;
        setTip({ text, box: target.getBoundingClientRect() });
      }, wait);
    };
    const over = (event: PointerEvent) => {
      if (event.pointerType === 'mouse' && !event.buttons) aim(event.target);
    };
    const focus = (event: FocusEvent) => {
      if (event.target instanceof Element && event.target.matches(':focus-visible'))
        aim(event.target);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') clear();
    };
    document.addEventListener('pointerover', over);
    document.documentElement.addEventListener('pointerleave', clear);
    document.addEventListener('pointerdown', clear, true);
    document.addEventListener('focusin', focus);
    document.addEventListener('focusout', clear);
    document.addEventListener('scroll', clear, true);
    document.addEventListener('keydown', key, true);
    return () => {
      clear();
      document.removeEventListener('pointerover', over);
      document.documentElement.removeEventListener('pointerleave', clear);
      document.removeEventListener('pointerdown', clear, true);
      document.removeEventListener('focusin', focus);
      document.removeEventListener('focusout', clear);
      document.removeEventListener('scroll', clear, true);
      document.removeEventListener('keydown', key, true);
    };
  }, []);
  // Below the control, above it near the bottom, always inside the window.
  useLayoutEffect(() => {
    const node = label.current;
    if (!node || !tip) return;
    const { width, height } = node.getBoundingClientRect();
    const below = tip.box.bottom + 6 + height <= window.innerHeight - 4;
    node.style.left = `${Math.min(
      window.innerWidth - width - 4,
      Math.max(4, tip.box.left + tip.box.width / 2 - width / 2),
    )}px`;
    node.style.top = `${below ? tip.box.bottom + 6 : tip.box.top - height - 6}px`;
  }, [tip]);
  return tip
    ? createPortal(
        <div
          ref={label}
          role="tooltip"
          className="pointer-events-none fixed left-0 top-0 z-[100] max-w-64 rounded-md border border-slate-600 bg-slate-800 px-2 py-1 text-[11px] leading-snug text-slate-50 shadow-lg shadow-black/40"
        >
          {tip.text}
        </div>,
        document.body,
      )
    : null;
}
