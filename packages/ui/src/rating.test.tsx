import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Rating, RatingInput, formatRating, roundRating } from './rating.js';

afterEach(cleanup);
const kinds = (root: ParentNode) =>
  Array.from(root.querySelectorAll('.hb-rating-star')).map((s) => s.getAttribute('data-kind'));

describe('Rating', () => {
  it('renders nothing for null by default and the optional empty text', () => {
    const { container, rerender } = render(<Rating value={null} />);
    expect(container.innerHTML).toBe('');
    rerender(<Rating value={undefined} />);
    expect(container.innerHTML).toBe('');
    rerender(<Rating value={null} emptyText="Bez hodnocení" />);
    expect(screen.getByText('Bez hodnocení')).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('draws five stars with a half star and names the value', () => {
    render(<Rating value={3.5} />);
    const img = screen.getByRole('img', { name: 'Hodnocení 3,5 z 5' });
    expect(kinds(img)).toEqual(['full', 'full', 'full', 'half', 'empty']);
    // the half fill is a nested 12 px viewport, no clipPath ids to collide
    expect(img.querySelector('[data-kind=half] svg')?.getAttribute('width')).toBe('12');
    expect(img.querySelector('clipPath')).toBeNull();
  });

  it('rounds stars to the nearest half but shows the real value with a Czech comma', () => {
    render(<Rating value={4.26} showValue size="detail" />);
    const img = screen.getByRole('img', { name: 'Hodnocení 4,3 z 5' });
    expect(kinds(img)).toEqual(['full', 'full', 'full', 'full', 'half']);
    expect(img.dataset.size).toBe('detail');
    expect(img.querySelector('.hb-rating-num')?.textContent).toBe('4,3');
    expect(roundRating(4.74)).toBe(4.5);
    expect(roundRating(4.76)).toBe(5);
    expect(roundRating(7)).toBe(5);
    expect(formatRating(0.5)).toBe('0,5');
    expect(formatRating(5)).toBe('5');
  });

  it('shows 0 as five empty stars and 5 as five full ones', () => {
    const { rerender } = render(<Rating value={0} />);
    expect(kinds(screen.getByRole('img', { name: 'Hodnocení 0 z 5' }))).toEqual(
      Array(5).fill('empty'),
    );
    rerender(<Rating value={5} />);
    expect(kinds(screen.getByRole('img', { name: 'Hodnocení 5 z 5' }))).toEqual(
      Array(5).fill('full'),
    );
  });

  it('compact variant is one star plus the number for dense rows', () => {
    render(<Rating value={0.5} variant="compact" data-testid="r" />);
    const img = screen.getByTestId('r');
    expect(img.getAttribute('aria-label')).toBe('Hodnocení 0,5 z 5');
    expect(img.querySelectorAll('.hb-rating-star')).toHaveLength(1);
    expect(img.textContent).toBe('0,5');
  });
});

describe('RatingInput', () => {
  function setup(value: number | null, props: Partial<Parameters<typeof RatingInput>[0]> = {}) {
    const onChange = vi.fn();
    render(<RatingInput value={value} onChange={onChange} data-testid="rate" {...props} />);
    return onChange;
  }

  it('has five 1–5 buttons in a named group that describes the value', () => {
    setup(3.5, { label: 'Moje hodnocení' });
    const group = screen.getByRole('group', { name: 'Moje hodnocení' });
    expect(group.getAttribute('aria-describedby')).toBeTruthy();
    expect(document.getElementById(group.getAttribute('aria-describedby')!)?.textContent).toBe(
      '3,5 z 5',
    );
    const pressed = [1, 2, 3, 4, 5].map((n) =>
      screen.getByRole('button', { name: `${n} z 5` }).getAttribute('aria-pressed'),
    );
    expect(pressed).toEqual(['true', 'true', 'true', 'mixed', 'false']);
  });

  it('tap sets whole stars, tap on the current value takes half a star off', () => {
    const onChange = setup(4);
    fireEvent.click(screen.getByTestId('rate-2'));
    expect(onChange).toHaveBeenLastCalledWith(2);
    fireEvent.click(screen.getByTestId('rate-4'));
    expect(onChange).toHaveBeenLastCalledWith(3.5);
  });

  it('Smazat clears an existing value, including 0, and is absent without one', () => {
    const onChange = setup(0);
    expect(
      document.getElementById(
        screen.getByRole('group', { name: 'Hodnocení' }).getAttribute('aria-describedby')!,
      )?.textContent,
    ).toBe('0 z 5');
    fireEvent.click(screen.getByRole('button', { name: 'Smazat' }));
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it('without a value it offers no Smazat and says Bez hodnocení', () => {
    setup(null);
    expect(screen.queryByRole('button', { name: 'Smazat' })).toBeNull();
    expect(screen.getByText('Bez hodnocení')).toBeTruthy();
    expect(screen.getByTestId('rate-1').getAttribute('aria-pressed')).toBe('false');
  });

  it('disabled and busy block every button; busy marks the group', () => {
    const onChange = setup(2, { busy: true });
    const group = screen.getByTestId('rate');
    expect(group.getAttribute('aria-busy')).toBe('true');
    for (const button of screen.getAllByRole('button'))
      expect(button).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByTestId('rate-3'));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('disabled blocks the stars and Smazat without marking busy', () => {
    const onChange = setup(2, { disabled: true });
    expect(screen.getByTestId('rate').getAttribute('aria-busy')).toBeNull();
    fireEvent.click(screen.getByTestId('rate-clear'));
    fireEvent.click(screen.getByTestId('rate-5'));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('uses the same star shape as Rating', () => {
    const { container } = render(
      <>
        <Rating value={1} />
        <RatingInput value={1} onChange={() => undefined} />
      </>,
    );
    const paths = new Set(
      Array.from(container.querySelectorAll('.hb-rating-star path')).map((p) =>
        p.getAttribute('d'),
      ),
    );
    expect(paths.size).toBe(1);
  });
});
