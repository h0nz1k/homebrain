import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { ComponentSection } from '../ComponentSection';
import { ratingSpecs } from './rating';

afterEach(cleanup);

it('shows every rating state in both catalog themes', () => {
  const { container } = render(
    <>
      {ratingSpecs.map((spec) => (
        <ComponentSection key={spec.id} s={spec} mode="both" />
      ))}
    </>,
  );
  for (const theme of ['light', 'dark']) {
    const pane = (id: string) => container.querySelector(`#${id} [data-theme="${theme}"]`)!;
    const labels = Array.from(pane('rating').querySelectorAll('[role=img]')).map((el) =>
      el.getAttribute('aria-label'),
    );
    expect(new Set(labels)).toEqual(
      new Set(['Hodnocení 0,5 z 5', 'Hodnocení 3,5 z 5', 'Hodnocení 5 z 5']),
    );
    expect(pane('rating').textContent).toContain('Bez hodnocení');
    const groups = pane('rating-input').querySelectorAll('[role=group]');
    expect(groups).toHaveLength(5);
    expect(pane('rating-input').querySelector('[aria-busy=true]')).not.toBeNull();
    expect(pane('rating-input').querySelectorAll('[aria-pressed=mixed]').length).toBeGreaterThan(0);
  }
});
