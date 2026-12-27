// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { DisclosureStrip, disclosureStripStyles } from './disclosure-strip.js';

it('keeps the readings and status on one accessible disclosure button', () => {
  const onToggle = vi.fn();
  const props = {
    icon: <span aria-hidden="true">●</span>,
    title: 'Kávovar',
    readings: <span>54 W</span>,
    status: <span>Pracuje</span>,
    label: 'Kávovar 54 W Pracuje',
    controls: 'details',
    onToggle,
  };
  const { rerender } = render(<DisclosureStrip {...props} expanded={false} />);
  const button = screen.getByRole('button', { name: 'Kávovar 54 W Pracuje' });
  expect(screen.getAllByRole('button')).toEqual([button]);
  expect(within(button).getByText('54 W')).toBeTruthy();
  expect(button.getAttribute('aria-controls')).toBe('details');
  expect(button.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(button);
  expect(onToggle).toHaveBeenCalledOnce();
  rerender(<DisclosureStrip {...props} expanded />);
  expect(button.getAttribute('aria-expanded')).toBe('true');
  expect(disclosureStripStyles()).toContain('width:100%');
});
