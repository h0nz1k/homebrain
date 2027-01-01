import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import {
  DIET_TEXT,
  DietIcon,
  DietSymbols,
  INLINE_TEXT,
  SoyIcon,
  dietLabels,
  inlineMarks,
} from './diet';
import { SearchField } from './search-field';
import { useState } from 'react';
import { fireEvent } from '@testing-library/react';

afterEach(cleanup);

it('names each present symbol and keeps both slots in a fixed order', () => {
  const { container } = render(<DietSymbols diet={['lactose_free', 'gluten_free']} />);
  const named = screen.getAllByRole('img').map((el) => el.getAttribute('aria-label'));
  expect(named).toEqual(['bez lepku', 'bez laktózy']);
  const slots = container.querySelectorAll('.hb-diet-slot');
  expect(Array.from(slots).map((el) => el.getAttribute('data-diet'))).toEqual([
    'gluten_free',
    'lactose_free',
  ]);
});

it('reserves the empty slot so symbols line up and never draws an unknown label', () => {
  const { container } = render(<DietSymbols diet={['lactose_free', 'vegan']} />);
  expect(screen.getAllByRole('img')).toHaveLength(1);
  const [first, second] = Array.from(container.querySelectorAll('.hb-diet-slot'));
  expect(first?.hasAttribute('data-empty')).toBe(true);
  expect(first?.getAttribute('aria-hidden')).toBe('true');
  expect(second?.getAttribute('aria-label')).toBe('bez laktózy');
});

it('renders nothing without labels unless the column is reserved', () => {
  const { container, rerender } = render(<DietSymbols diet={[]} />);
  expect(container.innerHTML).toBe('');
  rerender(<DietSymbols diet={null} reserve />);
  expect(container.querySelectorAll('.hb-diet-slot[data-empty]')).toHaveLength(2);
  expect(screen.queryAllByRole('img')).toHaveLength(0);
});

it('draws two different decorative icons with the shared texts', () => {
  const { container } = render(
    <>
      <DietIcon diet="gluten_free" />
      <DietIcon diet="lactose_free" />
    </>,
  );
  const paths = Array.from(container.querySelectorAll('svg')).map((svg) => svg.innerHTML);
  expect(paths[0]).not.toBe(paths[1]);
  expect(container.querySelectorAll('[aria-hidden=true]').length).toBeGreaterThanOrEqual(2);
  expect(DIET_TEXT).toEqual({ gluten_free: 'bez lepku', lactose_free: 'bez laktózy' });
  expect(dietLabels(['x', 'lactose_free', 'gluten_free'])).toEqual(['gluten_free', 'lactose_free']);
});

it('inline marks keep a fixed order and never invent a soy symbol', () => {
  expect(
    inlineMarks({
      diet: ['lactose_free', 'gluten_free'],
      allergens: { contains: ['soy'], may: [] },
    }),
  ).toEqual(['gluten_free', 'lactose_free', 'soy']);
  expect(inlineMarks({ allergens: { contains: [], may: ['soy'] } })).toEqual(['soy_may']);
  expect(inlineMarks({ allergens: null, diet: [] })).toEqual([]);
  expect(inlineMarks({ allergens: { contains: ['milk'], may: [] } })).toEqual(['info']);
  expect(inlineMarks({ diet_note: 'k_free' })).toEqual(['k_free']);
  const { container, rerender } = render(
    <DietSymbols look="inline" marks={['gluten_free', 'soy', 'soy_may']} />,
  );
  expect(screen.getAllByRole('img').map((el) => el.getAttribute('aria-label'))).toEqual([
    INLINE_TEXT.gluten_free,
    INLINE_TEXT.soy,
    INLINE_TEXT.soy_may,
  ]);
  expect(container.querySelector('svg')?.getAttribute('width')).toBe('18');
  const pods = Array.from(container.querySelectorAll('.hb-soy-icon')).map((svg) => svg.outerHTML);
  expect(pods[0]).not.toBe(pods[1]);
  expect(container.querySelectorAll('.hb-soy-icon circle').length).toBeGreaterThanOrEqual(3);
  rerender(<DietSymbols look="inline" marks={[]} />);
  expect(container.innerHTML).toBe('');
});

it('draws a crossed soy pod for the Bez sóji chip, distinct from contains-soy', () => {
  const { container } = render(
    <>
      <SoyIcon />
      <SoyIcon crossed />
      <SoyIcon may />
    </>,
  );
  const [contains, crossed, may] = Array.from(container.querySelectorAll('.hb-soy-icon'));
  const pod = (svg?: Element) => svg?.querySelector('g path')?.getAttribute('d');
  expect(pod(contains)).toBeTruthy();
  expect(pod(crossed)).toBe(pod(contains));
  expect(pod(may)).toBe(pod(contains));
  expect(contains?.outerHTML).not.toBe(crossed?.outerHTML);
  expect(crossed?.getAttribute('data-crossed')).toBe('');
  expect(crossed?.innerHTML).toContain('M4 4l16 16');
});

it('search field is named, controlled and clears back to focus', () => {
  function Demo() {
    const [value, setValue] = useState('');
    return <SearchField value={value} onChange={setValue} label="Hledat v akcích" />;
  }
  render(<Demo />);
  const input = screen.getByRole('searchbox', { name: 'Hledat v akcích' });
  expect(screen.queryByRole('button', { name: 'Vymazat hledání' })).toBeNull();
  fireEvent.change(input, { target: { value: 'máslo' } });
  fireEvent.click(screen.getByRole('button', { name: 'Vymazat hledání' }));
  expect((input as HTMLInputElement).value).toBe('');
  expect(document.activeElement).toBe(input);
});
