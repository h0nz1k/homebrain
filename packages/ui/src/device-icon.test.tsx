/**
 * Tests for DeviceIcon — renders every kind, checks size, aria props, NAS bays,
 * data-detail attribute, and absence of removed token --hb-dev-poe.
 * No jest-dom: uses plain getAttribute() / toBeTruthy().
 */
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DeviceIcon } from './device-icon.js';
import type { DeviceKind } from './device-kind.js';

afterEach(cleanup);

const ALL_KINDS: DeviceKind[] = [
  'minipc',
  'nas',
  'vm',
  'ct',
  'router',
  'switch-large',
  'switch-compact',
  'switch-mini',
  'ap-ceiling',
  'ap-ceiling-square',
  'ap-wall',
  'ap-outdoor',
  'internet',
  'generic',
];

describe('DeviceIcon — renders each kind as an SVG', () => {
  for (const kind of ALL_KINDS) {
    it(`kind="${kind}" renders an <svg>`, () => {
      const { container } = render(<DeviceIcon kind={kind} />);
      const svg = container.querySelector('svg');
      expect(svg).toBeTruthy();
      cleanup();
    });
  }
});

describe('DeviceIcon — size prop', () => {
  it('defaults to 40 px', () => {
    const { container } = render(<DeviceIcon kind="minipc" />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('width')).toBe('40');
    expect(svg.getAttribute('height')).toBe('40');
  });

  it('respects custom size', () => {
    const { container } = render(<DeviceIcon kind="router" size={64} />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('width')).toBe('64');
    expect(svg.getAttribute('height')).toBe('64');
  });

  it('renders at 24 px without error', () => {
    const { container } = render(<DeviceIcon kind="ap-ceiling" size={24} />);
    expect(container.querySelector('svg')).toBeTruthy();
  });

  it('renders at 72 px without error', () => {
    const { container } = render(<DeviceIcon kind="ap-wall" size={72} />);
    expect(container.querySelector('svg')).toBeTruthy();
  });
});

describe('DeviceIcon — accessibility', () => {
  it('is aria-hidden when no title', () => {
    const { container } = render(<DeviceIcon kind="vm" />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.getAttribute('role')).toBeNull();
  });

  it('has role=img and <title> when title is set', () => {
    const { container } = render(<DeviceIcon kind="nas" title="Synology NAS" />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('role')).toBe('img');
    expect(svg.getAttribute('aria-hidden')).toBeNull();
    const title = svg.querySelector('title');
    expect(title).toBeTruthy();
    expect(title!.textContent).toBe('Synology NAS');
  });
});

describe('DeviceIcon — NAS bays prop', () => {
  it('bays=1 renders 1 bay element', () => {
    const { container } = render(<DeviceIcon kind="nas" bays={1} />);
    const bays = container.querySelectorAll('[data-bay]');
    expect(bays.length).toBe(1);
  });

  it('bays=2 (default) renders 2 bay elements', () => {
    const { container } = render(<DeviceIcon kind="nas" />);
    const bays = container.querySelectorAll('[data-bay]');
    expect(bays.length).toBe(2);
  });

  it('bays=4 renders 4 bay elements', () => {
    const { container } = render(<DeviceIcon kind="nas" bays={4} />);
    const bays = container.querySelectorAll('[data-bay]');
    expect(bays.length).toBe(4);
  });
});

describe('DeviceIcon — data-detail attribute', () => {
  it('size=28 sets data-detail="simple"', () => {
    const { container } = render(<DeviceIcon kind="minipc" size={28} />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('data-detail')).toBe('simple');
  });

  it('size=32 sets data-detail="simple"', () => {
    const { container } = render(<DeviceIcon kind="router" size={32} />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('data-detail')).toBe('simple');
  });

  it('size=64 sets data-detail="full"', () => {
    const { container } = render(<DeviceIcon kind="switch-large" size={64} />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('data-detail')).toBe('full');
  });

  it('size=40 (default) sets data-detail="full"', () => {
    const { container } = render(<DeviceIcon kind="nas" />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('data-detail')).toBe('full');
  });
});

describe('DeviceIcon — NAS bays visible in simple variant', () => {
  it('simple NAS bays=1 renders 1 bay slot', () => {
    const { container } = render(<DeviceIcon kind="nas" bays={1} size={28} />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('data-detail')).toBe('simple');
    const bays = container.querySelectorAll('[data-bay]');
    expect(bays.length).toBe(1);
  });

  it('simple NAS bays=4 renders 4 bay slots', () => {
    const { container } = render(<DeviceIcon kind="nas" bays={4} size={28} />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('data-detail')).toBe('simple');
    const bays = container.querySelectorAll('[data-bay]');
    expect(bays.length).toBe(4);
  });
});

describe('DeviceIcon — no PoE colour token', () => {
  it('no element in any kind references --hb-dev-poe', () => {
    for (const kind of ALL_KINDS) {
      const { container } = render(<DeviceIcon kind={kind} />);
      const svg = container.querySelector('svg')!;
      // Serialise the SVG and check for the removed token
      expect(svg.innerHTML).not.toContain('--hb-dev-poe');
      cleanup();
    }
  });
});

describe('DeviceIcon — switch simple variant data-ports (item 12)', () => {
  it('switch-large simple has data-ports="16" (2 rows × 8)', () => {
    const { container } = render(<DeviceIcon kind="switch-large" size={28} />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('data-detail')).toBe('simple');
    expect(svg.getAttribute('data-ports')).toBe('16');
  });

  it('switch-compact simple has data-ports="8" (1 row of 8)', () => {
    const { container } = render(<DeviceIcon kind="switch-compact" size={28} />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('data-detail')).toBe('simple');
    expect(svg.getAttribute('data-ports')).toBe('8');
  });

  it('switch-mini simple has data-ports="5" (5 larger dots)', () => {
    const { container } = render(<DeviceIcon kind="switch-mini" size={28} />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('data-detail')).toBe('simple');
    expect(svg.getAttribute('data-ports')).toBe('5');
  });

  it('all three switch kinds have different data-ports values in simple variant', () => {
    const vals = (['switch-large', 'switch-compact', 'switch-mini'] as const).map((k) => {
      const { container } = render(<DeviceIcon kind={k} size={28} />);
      const v = container.querySelector('svg')!.getAttribute('data-ports');
      cleanup();
      return v;
    });
    expect(new Set(vals).size).toBe(3);
  });

  it('data-ports is absent in full variant (size=64)', () => {
    for (const k of ['switch-large', 'switch-compact', 'switch-mini'] as const) {
      const { container } = render(<DeviceIcon kind={k} size={64} />);
      const svg = container.querySelector('svg')!;
      expect(svg.getAttribute('data-detail')).toBe('full');
      expect(svg.getAttribute('data-ports')).toBeNull();
      cleanup();
    }
  });
});

describe('DeviceIcon — router simple variant has WAN port (item 1)', () => {
  it('router size=28 (simple) has data-wan="1" on the SVG', () => {
    const { container } = render(<DeviceIcon kind="router" size={28} />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('data-detail')).toBe('simple');
    expect(svg.getAttribute('data-wan')).toBe('1');
  });

  it('router size=40 (full) does NOT have data-wan on the SVG', () => {
    const { container } = render(<DeviceIcon kind="router" size={40} />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('data-detail')).toBe('full');
    expect(svg.getAttribute('data-wan')).toBeNull();
  });
});

describe('DeviceIcon — internet globe has no fill (item 2)', () => {
  it('internet globe circle has fill="none" — not confused with AP ceiling disc', () => {
    const { container } = render(<DeviceIcon kind="internet" size={40} />);
    const svg = container.querySelector('svg')!;
    // The globe circle has r=24. It must have fill="none".
    const circles = Array.from(svg.querySelectorAll('circle'));
    const globe = circles.find((c) => c.getAttribute('r') === '24');
    expect(globe).toBeTruthy();
    expect(globe!.getAttribute('fill')).toBe('none');
  });

  it('internet simple variant globe circle also has fill="none"', () => {
    const { container } = render(<DeviceIcon kind="internet" size={28} />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('data-detail')).toBe('simple');
    const circles = Array.from(svg.querySelectorAll('circle'));
    const globe = circles.find((c) => c.getAttribute('r') === '24');
    expect(globe).toBeTruthy();
    expect(globe!.getAttribute('fill')).toBe('none');
  });
});

describe('DeviceIcon — generic has no fill (item 2)', () => {
  it('generic body rect has fill="none" — cannot be confused with a light switch', () => {
    const { container } = render(<DeviceIcon kind="generic" size={40} />);
    const svg = container.querySelector('svg')!;
    // The body is a rect with width=56. It should have fill="none".
    const rects = Array.from(svg.querySelectorAll('rect'));
    const bodyRect = rects.find((r) => r.getAttribute('width') === '56');
    expect(bodyRect).toBeTruthy();
    expect(bodyRect!.getAttribute('fill')).toBe('none');
  });

  it('generic simple variant body rect also has fill="none"', () => {
    const { container } = render(<DeviceIcon kind="generic" size={28} />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('data-detail')).toBe('simple');
    const rects = Array.from(svg.querySelectorAll('rect'));
    const bodyRect = rects.find((r) => r.getAttribute('width') === '56');
    expect(bodyRect).toBeTruthy();
    expect(bodyRect!.getAttribute('fill')).toBe('none');
  });
});
