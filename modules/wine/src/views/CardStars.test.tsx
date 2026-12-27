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

it('overview cards: stars with the number on rated wines, a dash on the rest, same footer', async () => {
  const wines = createSyntheticWines(2026);
  setWineApiFactory(() => createMockWineApi(wines));
  render(<WineView store={createEntityStore()} bindings={{}} />);
  const cards = await screen.findAllByTestId('wine-card');
  const rated = cards.filter((c) => c.querySelector('[data-testid=wine-card-stars]'));
  const unrated = cards.filter((c) => !c.querySelector('[data-testid=wine-card-stars]'));
  expect(rated.length).toBeGreaterThan(0);
  expect(unrated.length).toBeGreaterThan(0);
  // Every card has the footer, so rated and unrated cards in one row line up.
  for (const c of cards) expect(c.querySelector('.wine-card-foot')).not.toBeNull();
  for (const c of unrated) {
    expect(c.textContent).not.toContain('bez hodnocení');
    expect(c.querySelector('.wine-card-foot .hb-rating-none')?.textContent).toBe('–');
  }
  for (const c of rated) {
    const stars = c.querySelector('[data-testid=wine-card-stars]');
    const label = stars?.getAttribute('aria-label');
    expect(label).toMatch(/^Hodnocení \d(,5)? z 5$/);
    expect(c.querySelectorAll('.hb-rating-star')).toHaveLength(5);
    expect(stars?.querySelector('.hb-rating-num')?.textContent).toBe(
      label!.replace(/^Hodnocení (\S+) z 5$/, '$1'),
    );
  }
});
