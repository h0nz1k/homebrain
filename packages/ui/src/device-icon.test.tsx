/**
 * Tests for DeviceIcon — renders every kind, checks size, aria props, and NAS bays.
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
