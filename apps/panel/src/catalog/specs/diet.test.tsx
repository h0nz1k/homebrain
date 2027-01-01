import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { ComponentSection } from '../ComponentSection';
import { dietSpecs } from './diet';

afterEach(cleanup);

it('shows the diet symbols and the search field in both catalog themes', () => {
  const { container } = render(
    <>
      {dietSpecs.map((spec) => (
        <ComponentSection key={spec.id} s={spec} mode="both" />
      ))}
    </>,
  );
  for (const theme of ['light', 'dark']) {
    const pane = (id: string) => container.querySelector(`#${id} [data-theme="${theme}"]`)!;
    const names = Array.from(pane('diet-symbols').querySelectorAll('[role=img]')).map((el) =>
      el.getAttribute('aria-label'),
    );
    expect(new Set(names)).toEqual(
      new Set(['bez lepku', 'bez laktózy', 'obsahuje sóju', 'může obsahovat sóju']),
    );
    expect(pane('diet-symbols').textContent).toContain('bez laktózy');
    expect(pane('search-field').querySelectorAll('input[type=search]')).toHaveLength(2);
  }
});
