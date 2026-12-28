import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { DIET_TEXT, DietIcon, DietSymbols, dietLabels } from './diet';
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

it('pills show each present label with its text and keep no empty slot', () => {
  const { container, rerender } = render(
    <DietSymbols diet={['lactose_free', 'gluten_free']} look="pills" reserve />,
  );
  const pills = screen.getAllByRole('img');
  expect(pills.map((el) => el.getAttribute('aria-label'))).toEqual(['bez lepku', 'bez laktózy']);
  expect(pills.map((el) => el.textContent)).toEqual(['bez lepku', 'bez laktózy']);
  expect(container.querySelectorAll('[data-empty]')).toHaveLength(0);
  expect(container.querySelector('svg')?.getAttribute('width')).toBe('20');
  rerender(<DietSymbols diet={['lactose_free']} look="pills" reserve />);
  expect(container.querySelectorAll('.hb-diet-pill')).toHaveLength(1);
  rerender(<DietSymbols diet={[]} look="pills" reserve />);
  expect(container.innerHTML).toBe('');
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
