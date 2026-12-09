import { useLayoutEffect, type RefObject } from 'react';

/** Room kept between the active tab and the bar's left edge. */
const EDGE_PAD = 16;
/** Right-edge fade of the bar (`mask-image … #000 85%` in styles.ts): the tab must end before it. */
const FADE = 0.15;

/** Bar scrolled to its end → the fade mask hides nothing, so CSS can drop it. */
function markEnd(bar: HTMLElement) {
  const atEnd = bar.scrollLeft + bar.clientWidth >= bar.scrollWidth - 1;
  if (atEnd) bar.dataset.atEnd = '';
  else delete bar.dataset.atEnd;
}

/**
 * Phones: the Topení tab bar scrolls sideways, so the active tab (picked by tap or opened
 * straight from the URL, e.g. „Poruchy a upozornění“) may sit off-screen. Scrolls only the bar
 * horizontally – never the page (no `scrollIntoView`, which may also move ancestors).
 * Does nothing when the bar fits (desktop) or the tab is already fully visible.
 */
export function useActiveTabInView(root: RefObject<HTMLElement | null>, tab: string, on: boolean) {
  useLayoutEffect(() => {
    const active = root.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]');
    const bar = active?.parentElement;
    if (!on || !active || !bar) return;
    const b = active.getBoundingClientRect();
    const c = bar.getBoundingClientRect();
    if (b.left < c.left) bar.scrollLeft -= c.left - b.left + EDGE_PAD;
    else if (b.right > c.right - c.width * FADE)
      bar.scrollLeft += b.right - c.right + c.width * FADE;
    markEnd(bar);
    const onScroll = () => markEnd(bar);
    bar.addEventListener('scroll', onScroll, { passive: true });
    return () => bar.removeEventListener('scroll', onScroll);
  }, [root, tab, on]);
}
