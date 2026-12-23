import 'overlayscrollbars/overlayscrollbars.css';
import { OverlayScrollbars } from 'overlayscrollbars';

/**
 * Give a scrolling element thin scrollbars that float over its content and
 * fade when idle, so nothing shifts when they appear:
 * `<div ref={overlayScroll} className="overflow-y-auto">`. The element stays
 * the one that scrolls; only its native bars are replaced.
 */
export function overlayScroll(element: HTMLElement | null) {
  if (!element) return;
  const style = getComputedStyle(element);
  const instance = OverlayScrollbars(
    { target: element, elements: { viewport: element } },
    {
      overflow: {
        x: style.overflowX === 'hidden' ? 'hidden' : 'scroll',
        y: style.overflowY === 'hidden' ? 'hidden' : 'scroll',
      },
      scrollbars: {
        theme: 'os-theme-light cbcter-scroll',
        autoHide: 'move',
        autoHideDelay: 700,
        clickScroll: true,
      },
    },
  );
  return () => instance.destroy();
}
