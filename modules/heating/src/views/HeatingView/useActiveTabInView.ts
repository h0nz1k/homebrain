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

function isLastRadio(bar: HTMLElement, active: HTMLElement) {
  const radios = bar.querySelectorAll<HTMLElement>('[role="radio"]');
  return radios.length > 0 && radios[radios.length - 1] === active;
}

/** Scroll the bar so the active tab is fully visible beside the right-edge fade. */
function alignActiveTab(bar: HTMLElement, active: HTMLElement) {
  for (let pass = 0; pass < 3; pass += 1) {
    const b = active.getBoundingClientRect();
    const c = bar.getBoundingClientRect();
    const fade = c.width * FADE;
    let moved = false;
    if (b.left < c.left) {
      bar.scrollLeft -= c.left - b.left + EDGE_PAD;
      moved = true;
    } else if (b.right > c.right - fade) {
      if (isLastRadio(bar, active)) bar.scrollLeft = Math.max(0, bar.scrollWidth - bar.clientWidth);
      else bar.scrollLeft += b.right - c.right + fade;
      moved = true;
    }
    if (!moved) break;
  }
  markEnd(bar);
}

/**
 * Phones: the Topení tab bar scrolls sideways, so the active tab (picked by tap or opened
 * straight from the URL, e.g. „Poruchy a upozornění“) may sit off-screen. Scrolls only the bar
 * horizontally – never the page (no `scrollIntoView`, which may also move ancestors).
 * Re-runs after paint, bar resize, and font load so CI/headless late layout does not leave the
 * tab clipped. Does nothing when the bar fits (desktop) or the tab is already fully visible.
 */
export function useActiveTabInView(root: RefObject<HTMLElement | null>, tab: string, on: boolean) {
  useLayoutEffect(() => {
    const host = root.current;
    if (!on || !host) return;

    const run = () => {
      const active = host.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]');
      const bar = active?.parentElement;
      if (!active || !bar || bar.getAttribute('role') !== 'radiogroup') return;
      alignActiveTab(bar, active);
    };

    run();

    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(run);
    });

    const bar = host.querySelector<HTMLElement>('[role="radiogroup"]');
    let ro: ResizeObserver | undefined;
    if (bar && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => run());
      ro.observe(bar);
      for (const btn of bar.querySelectorAll('button')) ro.observe(btn);
    }

    const fonts = document.fonts?.ready;
    void fonts?.then(() => {
      requestAnimationFrame(() => {
        requestAnimationFrame(run);
      });
    });

    const onScroll = () => {
      if (bar) markEnd(bar);
    };
    bar?.addEventListener('scroll', onScroll, { passive: true });

    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      ro?.disconnect();
      bar?.removeEventListener('scroll', onScroll);
    };
  }, [root, tab, on]);
}
