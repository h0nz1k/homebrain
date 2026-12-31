// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { SHOP_COLORS, ShopMark, shopInitial, shopKind } from './ShopMark.js';

afterEach(cleanup);

function contrast(a: string, b: string) {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

it('gives a known shop its colour pair and initial', () => {
  const { container } = render(<ShopMark shop="Rohlik.cz" />);
  const mark = container.querySelector('.rc-mark')!;
  expect(mark.getAttribute('data-kind')).toBe('known');
  expect(mark.getAttribute('data-shop')).toBe('Rohlik.cz');
  expect(mark.getAttribute('aria-hidden')).toBe('true');
  expect(mark.textContent).toBe('R');
});

it('keeps an unknown shop neutral with its initial', () => {
  const { container } = render(<ShopMark shop="testshop" />);
  const mark = container.querySelector('.rc-mark')!;
  expect(shopKind('testshop')).toBe('unknown');
  expect(mark.getAttribute('data-kind')).toBe('unknown');
  expect(mark.hasAttribute('data-shop')).toBe(false);
  expect(mark.textContent).toBe('T');
});

it('shows a receipt icon for an empty shop', () => {
  for (const shop of ['', '  ', null]) {
    cleanup();
    const { container } = render(<ShopMark shop={shop} />);
    const mark = container.querySelector('.rc-mark')!;
    expect(mark.getAttribute('data-kind')).toBe('empty');
    expect(mark.textContent).toBe('');
    expect(mark.querySelector('svg')).toBeTruthy();
  }
  expect(shopInitial('  ')).toBe('');
});

it('keeps every known ink at least 4.5:1 on its fill', () => {
  for (const [name, { fill, ink }] of Object.entries(SHOP_COLORS)) {
    expect(contrast(fill, ink), name).toBeGreaterThanOrEqual(4.5);
  }
});
