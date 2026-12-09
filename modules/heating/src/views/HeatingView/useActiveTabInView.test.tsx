import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { useRef } from 'react';
import { useActiveTabInView } from './useActiveTabInView.js';

const TABS = ['ted', 'mistnosti', 'trendy', 'sezony', 'rezimy', 'poruchy'];
const BAR_W = 300;
const TAB_W = 100;

/** jsdom has no layout: a 300 px bar with six 100 px tabs, rects follow `scrollLeft`. */
function Bar({ tab, on = true }: { tab: string; on?: boolean }) {
  const ref = useRef<HTMLElement>(null);
  useActiveTabInView(ref, tab, on);
  return (
    <header ref={ref}>
      <div role="radiogroup" data-testid="bar">
        {TABS.map((t) => (
          <button key={t} type="button" role="radio" aria-checked={t === tab} data-tab={t} />
        ))}
      </div>
    </header>
  );
}

function rect(left: number, width: number) {
  return { left, right: left + width, width, top: 0, bottom: 40, height: 40, x: left, y: 0 };
}

function layout() {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    if (this.getAttribute('role') === 'radiogroup') return rect(0, BAR_W) as DOMRect;
    const bar = this.parentElement!;
    const i = TABS.indexOf(this.dataset.tab ?? '');
    return rect(i * TAB_W - bar.scrollLeft, TAB_W) as DOMRect;
  });
  const scrolled = new WeakMap<HTMLElement, number>();
  Object.defineProperty(HTMLElement.prototype, 'scrollLeft', {
    configurable: true,
    get(this: HTMLElement) {
      return scrolled.get(this) ?? 0;
    },
    set(this: HTMLElement, v: number) {
      scrolled.set(this, Math.max(0, Math.min(v, TABS.length * TAB_W - BAR_W)));
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get: () => BAR_W,
  });
  Object.defineProperty(HTMLElement.prototype, 'scrollWidth', {
    configurable: true,
    get: () => TABS.length * TAB_W,
  });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (HTMLElement.prototype as { scrollLeft?: number }).scrollLeft;
  delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
  delete (HTMLElement.prototype as { scrollWidth?: number }).scrollWidth;
});

describe('useActiveTabInView', () => {
  it('opened straight on the last tab: the bar scrolls to its end, fade mask dropped', () => {
    layout();
    const { getByTestId } = render(<Bar tab="poruchy" />);
    const bar = getByTestId('bar');
    expect(bar.scrollLeft).toBe(TABS.length * TAB_W - BAR_W);
    expect('atEnd' in bar.dataset).toBe(true);
  });

  it('activating a tab left of the view scrolls back; a visible tab does not move the bar', () => {
    layout();
    const { getByTestId, rerender } = render(<Bar tab="poruchy" />);
    const bar = getByTestId('bar');
    rerender(<Bar tab="mistnosti" />);
    expect(bar.scrollLeft).toBeLessThanOrEqual(TAB_W);
    expect('atEnd' in bar.dataset).toBe(false);
    const before = bar.scrollLeft;
    rerender(<Bar tab="trendy" />);
    expect(bar.scrollLeft).toBe(before);
  });

  it('does nothing while the tabs are hidden', () => {
    layout();
    const { getByTestId } = render(<Bar tab="poruchy" on={false} />);
    expect(getByTestId('bar').scrollLeft).toBe(0);
  });

  it('re-aligns when scrollWidth is measured late (ResizeObserver)', () => {
    layout();
    let measured = false;
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', {
      configurable: true,
      get() {
        return measured ? TABS.length * TAB_W : BAR_W;
      },
    });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.getAttribute('role') === 'radiogroup') return rect(0, BAR_W) as DOMRect;
      const bar = this.parentElement!;
      const i = TABS.indexOf(this.dataset.tab ?? '');
      if (this.dataset.tab === 'poruchy' && !measured) return rect(100, TAB_W) as DOMRect;
      return rect(i * TAB_W - bar.scrollLeft, TAB_W) as DOMRect;
    });
    const callbacks: ResizeObserverCallback[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: ResizeObserverCallback) {
          callbacks.push(cb);
        }
        observe() {}
        disconnect() {}
      },
    );
    const { getByTestId } = render(<Bar tab="poruchy" />);
    const bar = getByTestId('bar');
    expect(bar.scrollLeft).toBe(0);
    measured = true;
    for (const cb of callbacks) cb([], {} as ResizeObserver);
    expect(bar.scrollLeft).toBe(TABS.length * TAB_W - BAR_W);
    expect('atEnd' in bar.dataset).toBe(true);
  });
});
