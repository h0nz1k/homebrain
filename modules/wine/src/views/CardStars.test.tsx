// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createEntityStore } from '@homebrain/ha-client';
import { createMockWineApi, setWineApiFactory } from '../api.js';
import { createSyntheticWines } from '../mock.js';
import WineView from './WineView.js';

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  setWineApiFactory(null);
});

it('overview cards: stars only on rated wines', async () => {
  const wines = createSyntheticWines(2026);
  setWineApiFactory(() => createMockWineApi(wines));
  render(<WineView store={createEntityStore()} bindings={{}} />);
  const cards = await screen.findAllByTestId('wine-card');
  const rated = cards.filter((c) => c.querySelector('[data-testid=wine-card-stars]'));
  const unrated = cards.filter((c) => !c.querySelector('[data-testid=wine-card-stars]'));
  expect(rated.length).toBeGreaterThan(0);
  expect(unrated.length).toBeGreaterThan(0);
  for (const c of unrated) {
    expect(c.textContent).not.toContain('bez hodnocení');
    expect(c.querySelector('.wine-card-foot')).toBeNull();
  }
  for (const c of rated) {
    const label = c.querySelector('[data-testid=wine-card-stars]')?.getAttribute('aria-label');
    expect(label).toMatch(/^Hodnocení \d(,5)? z 5$/);
    expect(c.querySelectorAll('.hb-rating-star')).toHaveLength(5);
  }
});
