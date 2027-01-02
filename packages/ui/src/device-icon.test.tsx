/**
 * Tests for DeviceIcon — renders every kind, checks size, aria props, NAS bays,
 * data-detail attribute, absence of removed token --hb-dev-poe, the appliance kinds and
 * the state prop (animation marks only while running/heating, error badge, reduced motion).
 * No jest-dom: uses plain getAttribute() / toBeTruthy().
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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
  'dishwasher',
  'washer',
  'dryer',
  'heat-pump',
  'tv',
  'dehumidifier',
  'wine-cooler',
  'coffee-maker',
  'printer',
];
const APPLIANCE_KINDS: DeviceKind[] = [
  'dishwasher',
  'washer',
  'dryer',
  'heat-pump',
  'tv',
  'dehumidifier',
  'wine-cooler',
  'coffee-maker',
  'printer',
];
/** Kinds with a moving part in the running/heating state (the TV only lights its screen). */
const ANIMATED: Array<[DeviceKind, 'spin' | 'drip' | 'wave' | 'paper' | 'coffee-steam']> = [
  ['washer', 'spin'],
  ['dryer', 'spin'],
  ['dishwasher', 'drip'],
  ['heat-pump', 'wave'],
  ['dehumidifier', 'drip'],
  ['printer', 'paper'],
  ['coffee-maker', 'coffee-steam'],
];
const componentsCss = readFileSync(join(import.meta.dirname, 'components.css'), 'utf8');
const tokensCss = readFileSync(join(import.meta.dirname, 'tokens.css'), 'utf8');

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

describe('DeviceIcon — appliance kinds', () => {
  for (const kind of APPLIANCE_KINDS) {
    for (const size of [24, 48, 96]) {
      it(`kind="${kind}" renders at ${size} px with data-kind and a body`, () => {
        const { container } = render(<DeviceIcon kind={kind} size={size} />);
        const svg = container.querySelector('svg')!;
        expect(svg.getAttribute('data-kind')).toBe(kind);
        expect(svg.getAttribute('data-detail')).toBe(size <= 32 ? 'simple' : 'full');
        expect(svg.getAttribute('viewBox')).toBe('0 0 64 64');
        // more than the gradient defs: the device itself is drawn
        expect(svg.querySelectorAll('rect, circle, path, ellipse').length).toBeGreaterThan(3);
        // drawn shapes only — no text (model names) and no embedded images
        expect(svg.querySelector('text, image')).toBeNull();
      });
    }
  }

  it('every appliance kind draws something different from the others (simple and full)', () => {
    for (const size of [24, 64]) {
      const drawings = APPLIANCE_KINDS.map((kind) => {
        const { container } = render(<DeviceIcon kind={kind} size={size} />);
        const html = container
          .querySelector('svg')!
          .innerHTML.replace(/id="[^"]*"|url\([^)]*\)/g, '');
        cleanup();
        return html;
      });
      expect(new Set(drawings).size).toBe(APPLIANCE_KINDS.length);
    }
  });

  it('washer and dryer keep round doors and reference hardware at every size', () => {
    for (const size of [24, 28, 40, 96]) {
      const washer = render(<DeviceIcon kind="washer" size={size} />).container;
      const washerDoor = washer.querySelector('[data-door]')!;
      const washerKnob = washer.querySelector('[data-knob]')!;
      expect(washerDoor.tagName.toLowerCase()).toBe('circle');
      expect(washer.querySelector('[data-drawer]')).toBeTruthy();
      expect(washer.querySelector('[data-display]')).toBeTruthy();
      expect(washer.querySelector('[data-intake]')).toBeNull();
      expect(washer.querySelector('rect[data-door]')).toBeNull();
      const washerDoorR = Number(washerDoor.getAttribute('r'));
      expect(washerDoorR).toBeGreaterThan(11);
      expect(washerDoorR).toBeLessThan(14);
      expect(washerDoor.getAttribute('fill')).toContain('--hb-dev-face');
      expect(washerKnob.getAttribute('fill')).toContain('--hb-dev-face');
      cleanup();

      const dryer = render(<DeviceIcon kind="dryer" size={size} />).container;
      const dryerDoor = dryer.querySelector('[data-door]')!;
      const dryerKnob = dryer.querySelector('[data-knob]')!;
      const intake = dryer.querySelector('[data-intake] circle')!;
      expect(dryerDoor.tagName.toLowerCase()).toBe('circle');
      expect(dryer.querySelector('[data-drawer]')).toBeTruthy();
      expect(dryer.querySelector('[data-display]')).toBeTruthy();
      expect(dryer.querySelector('[data-plinth]')).toBeTruthy();
      expect(intake).toBeTruthy();
      expect(Number(intake.getAttribute('cx'))).toBeGreaterThan(40);
      expect(Number(intake.getAttribute('cy'))).toBeGreaterThan(50);
      const dryerDoorR = Number(dryerDoor.getAttribute('r'));
      expect(dryerDoorR).toBeGreaterThan(washerDoorR + 3);
      expect(dryerKnob.getAttribute('fill')).toContain('--hb-dev-dark-port');
      expect(dryerDoor.getAttribute('fill')).toContain('--hb-dev-dark-port');
      cleanup();
    }
  });

  it('laundry running lights the panel and tumbles the load; only the washer has water', () => {
    for (const kind of ['washer', 'dryer'] as const) {
      for (const size of [24, 64]) {
        const idle = render(<DeviceIcon kind={kind} size={size} state="idle" />).container;
        expect(idle.querySelector('[data-panel="dark"]')).toBeTruthy();
        expect(idle.querySelector('[data-anim]')).toBeNull();
        cleanup();
        const running = render(<DeviceIcon kind={kind} size={size} state="running" />).container;
        const html = running.innerHTML;
        expect(running.querySelector('[data-panel="lit"]')).toBeTruthy();
        expect(running.querySelector('[data-anim="spin"]')).toBeTruthy();
        // water and laundry move on their own next to the turning drum, never upside down
        const water = running.querySelector('[data-anim="water"]');
        expect(water !== null).toBe(kind === 'washer');
        expect(running.querySelector('[data-drum-run]')!.closest('[data-anim]')).toBeNull();
        const cloths = running.querySelectorAll('[data-anim="cloth"]').length;
        expect(cloths).toBe(size > 32 ? (kind === 'dryer' ? 3 : 2) : kind === 'dryer' ? 2 : 1);
        expect(html).not.toContain('#d987a1');
        expect(html).not.toContain('#a69bdd');
        cleanup();
      }
    }
  });

  it.each([24, 28, 40, 96])(
    'laundry running lights the existing screen and shows the drum at %i px',
    (size) => {
      for (const kind of ['washer', 'dryer'] as const) {
        const idle = render(<DeviceIcon kind={kind} size={size} state="idle" />).container;
        const idleDisplay = idle.querySelector('[data-display]')!;
        expect(idleDisplay.getAttribute('fill')).toContain('--hb-dev-dark-port');
        expect(idle.querySelector('[data-display-lit]')).toBeNull();
        expect(idle.querySelector('[data-drum-run]')).toBeNull();
        const idleBox = {
          x: idleDisplay.getAttribute('x'),
          y: idleDisplay.getAttribute('y'),
          w: idleDisplay.getAttribute('width'),
          h: idleDisplay.getAttribute('height'),
        };
        cleanup();

        const running = render(<DeviceIcon kind={kind} size={size} state="running" />).container;
        const display = running.querySelector('[data-display]')!;
        const lit = running.querySelector('[data-display-lit]')!;
        const drumRun = running.querySelector('[data-drum-run]')!;
        expect(display.getAttribute('fill')).toContain('--hb-dev-dark-port');
        expect(display.getAttribute('x')).toBe(idleBox.x);
        expect(display.getAttribute('y')).toBe(idleBox.y);
        expect(display.getAttribute('width')).toBe(idleBox.w);
        expect(display.getAttribute('height')).toBe(idleBox.h);
        expect(lit).toBeTruthy();
        expect(Number(lit.getAttribute('x'))).toBeGreaterThanOrEqual(
          Number(display.getAttribute('x')),
        );
        expect(Number(lit.getAttribute('y'))).toBeGreaterThanOrEqual(
          Number(display.getAttribute('y')),
        );
        expect(
          Number(lit.getAttribute('x')) + Number(lit.getAttribute('width')),
        ).toBeLessThanOrEqual(
          Number(display.getAttribute('x')) + Number(display.getAttribute('width')),
        );
        expect(
          Number(lit.getAttribute('y')) + Number(lit.getAttribute('height')),
        ).toBeLessThanOrEqual(
          Number(display.getAttribute('y')) + Number(display.getAttribute('height')),
        );
        const litCssPx = (Number(lit.getAttribute('height')) * size) / 64;
        expect(litCssPx).toBeGreaterThanOrEqual(1);
        const litFill = lit.getAttribute('fill') ?? '';
        if (kind === 'washer') {
          expect(litFill).toContain('--hb-dev-accent');
          expect(litFill).toContain('--hb-dev-led');
        } else {
          expect(litFill).toContain('--hb-dev-heat');
          expect(litFill).not.toContain('--hb-dev-accent');
        }
        expect(drumRun).toBeTruthy();
        expect(drumRun.querySelector('path')).toBeTruthy();
        const drumFill = drumRun.innerHTML;
        if (kind === 'washer') {
          expect(drumFill).toContain('--hb-dev-accent');
          expect(drumFill).not.toContain('--hb-dev-heat');
        } else {
          expect(drumFill).toContain('--hb-dev-face');
        }
        const clipId = running.querySelector('clipPath')!.id;
        expect(
          running.querySelector(`g[clip-path="url(#${clipId})"] [data-drum-run]`),
        ).toBeTruthy();
        expect(running.querySelector('[data-anim="spin"]')).toBeTruthy();
        // warm drum and display belong to the running dryer only
        const porthole = running.querySelector(`g[clip-path="url(#${clipId})"]`)!.innerHTML;
        expect(porthole.includes('--hb-dev-heat')).toBe(kind === 'dryer');
        expect(running.innerHTML.includes('--hb-dev-heat')).toBe(kind === 'dryer');
        expect(running.innerHTML).not.toContain('--hb-ok');
        expect(running.innerHTML).not.toContain('--hb-dev-err');
        cleanup();
      }
    },
  );

  it.each([24, 28])(
    'laundry simple artwork drops hub noise and keeps product markers at %i px',
    (size) => {
      const washer = render(<DeviceIcon kind="washer" size={size} state="idle" />).container;
      expect(washer.querySelector('svg')?.getAttribute('data-detail')).toBe('simple');
      const washerDrum = washer.querySelector('[data-drum]')!;
      expect(washerDrum.querySelectorAll('circle').length).toBe(1);
      expect(washer.querySelector('[data-door]')!.getAttribute('fill')).toContain('--hb-dev-face');
      cleanup();

      const dryer = render(<DeviceIcon kind="dryer" size={size} state="idle" />).container;
      expect(dryer.querySelector('[data-drum]')!.querySelectorAll('circle').length).toBe(1);
      expect(dryer.querySelector('[data-intake]')!.querySelectorAll('circle').length).toBe(1);
      expect(dryer.querySelector('[data-control-panel]')).toBeTruthy();
      expect(dryer.querySelector('[data-door]')!.getAttribute('fill')).toContain(
        '--hb-dev-dark-port',
      );
      cleanup();
    },
  );

  it('full washer glass glare stays a short specular, not a hub-length arc', () => {
    const { container } = render(<DeviceIcon kind="washer" size={96} state="idle" />);
    const clipId = container.querySelector('clipPath')!.id;
    const glare = [...container.querySelectorAll(`g[clip-path="url(#${clipId})"] > path`)].find(
      (path) => path.getAttribute('stroke')?.includes('--hb-dev-face'),
    );
    expect(glare).toBeTruthy();
    expect(Number(glare!.getAttribute('stroke-width'))).toBeLessThanOrEqual(0.9);
    expect(Number(glare!.getAttribute('stroke-opacity'))).toBeLessThanOrEqual(0.32);
    const d = glare!.getAttribute('d') ?? '';
    const startX = Number(d.slice(1).split(' ')[0]);
    expect(startX).toBeGreaterThan(32 - 8.4 * 0.5);
  });

  it('dishwasher has no round door (no circle larger than a knob)', () => {
    const { container } = render(<DeviceIcon kind="dishwasher" size={24} />);
    const big = Array.from(container.querySelectorAll('circle')).filter(
      (c) => Number(c.getAttribute('r')) > 5,
    );
    expect(big).toEqual([]);
  });
});

describe('DeviceIcon — state prop', () => {
  it('has no data-state, animation marks or badge by default', () => {
    for (const kind of ALL_KINDS) {
      const { container } = render(<DeviceIcon kind={kind} />);
      const svg = container.querySelector('svg')!;
      expect(svg.getAttribute('data-state')).toBeNull();
      expect(svg.getAttribute('data-animated')).toBeNull();
      expect(svg.querySelector('[data-anim]')).toBeNull();
      expect(svg.innerHTML).not.toMatch(/hb-dev-(spin|drip|wave)/);
      expect(svg.querySelector('[data-badge]')).toBeNull();
      cleanup();
    }
  });

  for (const [kind, anim] of ANIMATED) {
    for (const size of [24, 64]) {
      it(`${kind} @${size}: "${anim}" animation only while running/heating`, () => {
        for (const state of kind === 'washer' || kind === 'dryer'
          ? (['running'] as const)
          : (['running', 'heating'] as const)) {
          const { container } = render(<DeviceIcon kind={kind} size={size} state={state} />);
          const svg = container.querySelector('svg')!;
          expect(svg.getAttribute('data-state')).toBe(state);
          expect(svg.getAttribute('data-animated')).toBe('true');
          const animation = anim;
          const marked = svg.querySelectorAll(`[data-anim="${animation}"]`);
          expect(marked.length).toBeGreaterThan(0);
          for (const el of marked) expect(el.getAttribute('class')).toBe(`hb-dev-${animation}`);
          cleanup();
        }
        for (const state of ['idle', 'error'] as const) {
          const { container } = render(<DeviceIcon kind={kind} size={size} state={state} />);
          const svg = container.querySelector('svg')!;
          expect(svg.getAttribute('data-animated')).toBeNull();
          expect(svg.querySelector('[data-anim]')).toBeNull();
          expect(svg.innerHTML).not.toMatch(/hb-dev-(spin|drip|wave)/);
          cleanup();
        }
      });
    }
  }

  it('only running laundry animates and every porthole has its own clip and gradients', () => {
    const { container } = render(
      <>
        <DeviceIcon kind="washer" size={24} state="running" />
        <DeviceIcon kind="washer" size={96} state="heating" />
        <DeviceIcon kind="dryer" size={24} state="running" />
        <DeviceIcon kind="dryer" size={96} state="idle" />
      </>,
    );
    const defs = Array.from(container.querySelectorAll('defs [id]'));
    expect(defs).toHaveLength(12);
    expect(new Set(defs.map((el) => el.id)).size).toBe(defs.length);
    for (const icon of container.querySelectorAll('svg')) {
      const clipId = icon.querySelector('clipPath')!.id;
      expect(icon.querySelector(`g[clip-path="url(#${clipId})"]`)).toBeTruthy();
      expect(icon.querySelector('[data-anim]') !== null).toBe(icon.dataset.state === 'running');
    }
  });

  it.each([24, 28, 40, 96])('washer drum turns only while running at %i px', (size) => {
    const { container, rerender } = render(<DeviceIcon kind="washer" size={size} state="idle" />);
    expect(container.querySelector('[data-drum]')).toBeTruthy();
    expect(container.querySelector('[data-anim="spin"]')).toBeNull();
    expect(container.querySelector('[data-anim="water"]')).toBeNull();
    rerender(<DeviceIcon kind="washer" size={size} state="running" />);
    expect(container.querySelector('[data-anim="water"]')).toBeTruthy();
    expect(container.querySelector('[data-anim="spin"]')).toBeTruthy();
    expect(container.querySelector('[data-panel="lit"]')).toBeTruthy();
    expect(container.querySelector('[data-display-lit]')).toBeTruthy();
    expect(container.querySelector('[data-drum-run]')).toBeTruthy();
    if (size <= 32) {
      expect(container.querySelector('svg')?.dataset.detail).toBe('simple');
    }
  });

  it('full dryer intake stays inside the plinth', () => {
    const { container } = render(<DeviceIcon kind="dryer" size={96} />);
    const num = (el: Element, name: string) => Number(el.getAttribute(name));
    const plinth = container.querySelector('[data-plinth]')!;
    const intake = container.querySelector('[data-intake] circle')!;
    const reach = num(intake, 'r') + num(intake, 'stroke-width') / 2;
    expect(num(intake, 'cy') - reach).toBeGreaterThanOrEqual(num(plinth, 'y'));
    expect(num(intake, 'cy') + reach).toBeLessThanOrEqual(num(plinth, 'y') + num(plinth, 'height'));
  });

  it.each(['washer', 'dryer'] as const)('%s lifters hug the drum wall while running', (kind) => {
    const { container } = render(<DeviceIcon kind={kind} size={96} state="running" />);
    const lifters = [...container.querySelectorAll('[data-lifter]')];
    expect(lifters).toHaveLength(3);
    for (const el of lifters) expect(el.getAttribute('d')).toMatch(/^M[\d.]+ [\d.]+v[\d.]+$/);
  });

  it('drum stays drawn when idle (only the animation mark is removed)', () => {
    for (const kind of ['washer', 'dryer'] as const) {
      const { container } = render(<DeviceIcon kind={kind} state="idle" />);
      const drum = container.querySelector('[data-drum]')!;
      expect(drum).toBeTruthy();
      expect(drum.getAttribute('class')).toBeNull();
      cleanup();
    }
  });

  it('heat pump waves are neutral when idle and warm while heating', () => {
    const idle = render(<DeviceIcon kind="heat-pump" />).container;
    expect(idle.querySelectorAll('[data-wave]').length).toBe(3);
    expect(idle.innerHTML).not.toContain('--hb-dev-heat');
    cleanup();
    const heating = render(<DeviceIcon kind="heat-pump" state="heating" />).container;
    expect(heating.querySelectorAll('[data-wave]').length).toBe(3);
    expect(heating.innerHTML).toContain('--hb-dev-heat');
  });

  it('tv lights its screen while running but has no animation', () => {
    const { container } = render(<DeviceIcon kind="tv" state="running" />);
    const svg = container.querySelector('svg')!;
    expect(svg.querySelector('[data-screen-on]')).toBeTruthy();
    expect(svg.getAttribute('data-animated')).toBeNull();
    expect(svg.querySelector('[data-anim]')).toBeNull();
    cleanup();
    expect(render(<DeviceIcon kind="tv" />).container.querySelector('[data-screen-on]')).toBeNull();
  });

  it('wine cooler: light on = lit interior, off = silhouettes; layer only fades', () => {
    for (const size of [24, 96]) {
      const off = render(<DeviceIcon kind="wine-cooler" size={size} />).container;
      const offLight = off.querySelector('[data-light]')!;
      expect(offLight.getAttribute('data-light')).toBe('off');
      expect((offLight as SVGGElement).style.opacity).toBe('0');
      // bottles stay drawn as silhouettes with the light off: two zones, divider, shelves
      expect(off.querySelectorAll('circle').length).toBeGreaterThan(8);
      expect(off.querySelector('[data-divider]')).toBeTruthy();
      expect(off.innerHTML).toContain('--hb-dev-wood');
      cleanup();
      const on = render(<DeviceIcon kind="wine-cooler" size={size} state="running" />).container;
      const svg = on.querySelector('svg')!;
      const light = on.querySelector('[data-light]')!;
      expect(light.getAttribute('data-light')).toBe('on');
      expect((light as SVGGElement).style.opacity).toBe('1');
      expect(light.getAttribute('class')).toBe('hb-dev-light');
      // as in the appliance: red wine in the smaller upper zone (zone 1), white in the lower (zone 2)
      for (const [zone, token] of [
        ['top', '--hb-dev-wine-red'],
        ['bottom', '--hb-dev-wine-white'],
      ]) {
        const bottles = [...light.querySelectorAll(`[data-bottle="${zone}"]`)];
        expect(bottles.length).toBeGreaterThan(0);
        for (const bottle of bottles) expect(bottle.getAttribute('fill')).toContain(token);
      }
      // the upper zone is the smaller one: fewer bottles, divider above the middle of the glass
      const top = light.querySelectorAll('[data-bottle="top"]').length;
      expect(top).toBeLessThan(light.querySelectorAll('[data-bottle="bottom"]').length);
      const glass = svg.querySelector('[data-glass]')!;
      const mid = Number(glass.getAttribute('y')) + Number(glass.getAttribute('height')) / 2;
      expect(Number(svg.querySelector('[data-divider]')!.getAttribute('y'))).toBeLessThan(mid);
      expect(light.innerHTML).toContain('--hb-dev-glow');
      // a lit interior is not an animation
      expect(svg.getAttribute('data-animated')).toBeNull();
      expect(svg.querySelector('[data-anim]')).toBeNull();
      cleanup();
    }
  });

  it('wine cooler light tokens exist in both themes', () => {
    for (const token of ['glow', 'wood', 'wine-red', 'wine-white'])
      expect(tokensCss.match(new RegExp(`--hb-dev-${token}:`, 'g'))!.length).toBe(3);
  });

  it('network kinds ignore running/heating', () => {
    for (const kind of ['minipc', 'nas', 'router', 'switch-large', 'ap-ceiling'] as const) {
      const idle = render(<DeviceIcon kind={kind} />).container.querySelector('svg')!.innerHTML;
      cleanup();
      const svg = render(<DeviceIcon kind={kind} state="running" />).container.querySelector(
        'svg',
      )!;
      expect(svg.getAttribute('data-animated')).toBeNull();
      const strip = (h: string) => h.replace(/id="[^"]*"|url\([^)]*\)/g, '');
      expect(strip(svg.innerHTML)).toBe(strip(idle));
      cleanup();
    }
  });

  it('error adds one small badge and leaves the rest of the icon unchanged', () => {
    for (const kind of ALL_KINDS) {
      for (const size of [24, 64]) {
        const strip = (h: string) => h.replace(/id="[^"]*"|url\([^)]*\)/g, '');
        const idle = render(<DeviceIcon kind={kind} size={size} />).container.querySelector('svg')!;
        const idleHtml = strip(idle.innerHTML);
        cleanup();
        const svg = render(
          <DeviceIcon kind={kind} size={size} state="error" />,
        ).container.querySelector('svg')!;
        const badges = svg.querySelectorAll('[data-badge="error"]');
        expect(badges.length).toBe(1);
        const badge = badges[0]!;
        expect(badge.innerHTML).toContain('--hb-dev-err');
        // small: the badge circle covers at most a third of the 64-unit box
        expect(Number(badge.querySelector('circle')!.getAttribute('r'))).toBeLessThanOrEqual(10);
        badge.remove();
        expect(strip(svg.innerHTML)).toBe(idleHtml);
        cleanup();
      }
    }
  });
});

describe('DeviceIcon — printer running badge', () => {
  it('marks only the running full variant with a green corner badge', () => {
    for (const size of [40, 64]) {
      const badge = render(
        <DeviceIcon kind="printer" size={size} state="running" />,
      ).container.querySelector('[data-badge="running"] circle')!;
      expect(badge.getAttribute('fill')).toBe('var(--hb-ok)');
      expect((Number(badge.getAttribute('r')) * 2 * 40) / 64).toBeGreaterThanOrEqual(8);
      cleanup();
      for (const state of ['idle', 'error'] as const) {
        const { container } = render(<DeviceIcon kind="printer" size={size} state={state} />);
        expect(container.querySelector('[data-badge="running"]')).toBeNull();
        cleanup();
      }
    }
    const { container } = render(<DeviceIcon kind="printer" size={24} state="running" />);
    expect(container.querySelector('[data-badge]')).toBeNull();
  });
});

describe('DeviceIcon — animation CSS respects prefers-reduced-motion', () => {
  it('animations are declared only inside a no-preference media block', () => {
    const start = componentsCss.indexOf('DeviceIcon state animations');
    expect(start).toBeGreaterThan(-1);
    const section = componentsCss.slice(start);
    const media = section.match(
      /@media \(prefers-reduced-motion: no-preference\) \{([\s\S]*?)\n\}/,
    );
    expect(media).toBeTruthy();
    for (const anim of [
      'spin',
      'drip',
      'wave',
      'paper',
      'coffee-steam',
      'coffee-flow',
      'water',
      'cloth',
    ]) {
      expect(media![1]).toMatch(new RegExp(`\\.hb-dev-${anim} \\{\\s*animation: hb-dev-${anim} `));
      expect(section).toContain(`@keyframes hb-dev-${anim} {`);
    }
    // outside the gated block no rule starts an hb-dev animation
    const outside = componentsCss.replace(media![0], '');
    expect(outside).not.toMatch(/animation:\s*hb-dev-/);
    // the wine cooler light fades only when motion is welcome; otherwise it switches
    expect(media![1]).toMatch(/\.hb-dev-light \{\s*transition: opacity /);
    expect(outside).not.toMatch(/hb-dev-light[^}]*transition/);
  });

  it('state colour tokens exist in all three palettes', () => {
    for (const token of [
      '--hb-dev-heat',
      '--hb-dev-err',
      '--hb-dev-badge-ring',
      '--hb-dev-dark-fin',
    ])
      expect(tokensCss.split(`${token}:`).length - 1).toBe(3);
  });
});

it.each([24, 64])('draws the coffee maker display and stream at %d px', (size) => {
  const view = render(<DeviceIcon kind="coffee-maker" size={size} state="off" />);
  expect(view.container.querySelector('[data-coffee-display="dark"]')).toBeTruthy();
  expect(view.container.querySelector('[data-coffee-stream]')).toBeNull();
  view.rerender(<DeviceIcon kind="coffee-maker" size={size} state="idle" />);
  expect(view.container.querySelector('[data-coffee-display="lit"]')).toBeTruthy();
  expect(view.container.querySelector('[data-coffee-stream]')).toBeNull();
  view.rerender(<DeviceIcon kind="coffee-maker" size={size} state="running" />);
  expect(view.container.querySelector('[data-coffee-display="lit"]')).toBeTruthy();
  expect(view.container.querySelector('[data-coffee-stream]')).toBeTruthy();
  // Large drawings show the coffee flowing and more steam; small ones stay simple.
  const moving = (name: string) => view.container.querySelectorAll(`[data-anim="${name}"]`).length;
  expect(moving('coffee-flow')).toBe(size > 32 ? 1 : 0);
  expect(moving('coffee-steam')).toBe(size > 32 ? 2 : 1);
});
