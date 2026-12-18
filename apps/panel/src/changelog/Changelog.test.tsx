import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ChangelogPage } from './Changelog';
import { type ChangelogData } from './filters';
import { ChangelogLink } from './navigation';

const data: ChangelogData = {
  moduleLabels: { wine: 'Víno', weather: 'Počasí', general: 'Obecné' },
  typeLabels: { new: 'Nové', improved: 'Vylepšení', fixed: 'Oprava', internal: 'Interní' },
  releases: [
    {
      version: '2026.11.0',
      date: '2026-11-18',
      entries: [
        {
          type: 'improved',
          module: 'weather',
          pr: 200,
          issues: [],
          text: 'Delší hodinová předpověď.',
        },
      ],
    },
    {
      version: '2026.12.0',
      date: '2026-12-18',
      summary: 'Nové nastavení teploty.',
      entries: [
        {
          type: 'new',
          module: 'wine',
          pr: 235,
          issues: [234],
          text: 'Ovládání chladničky je dostupné.',
        },
        {
          type: 'fixed',
          module: 'weather',
          pr: 236,
          issues: [],
          text: 'Oprava srážkové předpovědi.',
        },
        {
          type: 'internal',
          module: 'general',
          pr: 237,
          issues: [],
          text: 'Aktualizace automatických kontrol.',
        },
      ],
    },
  ],
  unreleased: { entries: [] },
};

const path = '/homebrain-dnes/changelog';

beforeEach(() => {
  window.history.replaceState(null, '', path);
  window.localStorage.clear();
});
afterEach(cleanup);

describe('Co je nového', () => {
  it('finds inflected Czech words, module titles, summaries and PR or issue numbers', () => {
    const { container } = render(<ChangelogPage data={data} installedVersion="2026.12.0" />);
    const search = screen.getByRole('searchbox');
    fireEvent.change(search, { target: { value: 'CHLADNICKA' } });
    expect(screen.getByText('chladničky', { selector: 'mark' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('1 změna v 1 verzi');
    expect(screen.queryByText('Oprava srážkové předpovědi.')).toBeNull();

    fireEvent.change(search, { target: { value: 'vino' } });
    expect(container.querySelector('mark')?.textContent).toBe('Víno');
    fireEvent.change(search, { target: { value: 'teploty' } });
    expect(screen.getByText('teploty', { selector: 'mark' })).toBeTruthy();
    fireEvent.change(search, { target: { value: '#234' } });
    expect(screen.getByText('#234', { selector: 'mark' })).toBeTruthy();

    const pull = screen.getByRole('link', { name: /Pull request #235/ });
    expect(pull.getAttribute('href')).toBe('https://github.com/h0nz1k/homebrain/pull/235');
    expect(pull.getAttribute('target')).toBe('_blank');
    expect(pull.getAttribute('rel')).toBe('noopener noreferrer');
    const issue = screen.getByRole('link', { name: /Issue #234/ });
    expect(issue.getAttribute('href')).toBe('https://github.com/h0nz1k/homebrain/issues/234');
    expect(screen.getByText('Nainstalováno')).toBeTruthy();
  });

  it('combines multiple types, module and period, and restores filters with Back', async () => {
    window.history.replaceState(null, '', `${path}?theme=light&type=improved&period=2026-11`);
    render(<ChangelogPage data={data} />);
    const improved = screen.getByRole('button', { name: 'Vylepšení' });
    const fixed = screen.getByRole('button', { name: 'Oprava' });
    expect(improved.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(fixed);
    fireEvent.change(screen.getByRole('combobox', { name: 'Modul' }), {
      target: { value: 'wine' },
    });
    expect(screen.getByRole('heading', { name: 'Žádné změny neodpovídají výběru' })).toBeTruthy();
    expect(window.location.search).toContain('type=improved&type=fixed&module=wine&period=2026-11');

    window.history.back();
    await waitFor(() => expect(window.location.search).not.toContain('module=wine'));
    expect(screen.getByText('Delší hodinová předpověď.')).toBeTruthy();
    expect(fixed.getAttribute('aria-pressed')).toBe('true');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'chybí' } });
    fireEvent.click(screen.getByRole('button', { name: 'Zrušit filtry' }));
    expect(window.location.search).toBe('?theme=light');
    expect(screen.getByText('Oprava srážkové předpovědi.')).toBeTruthy();
  });

  it('hides internal changes until requested and keeps older versions folded by default', () => {
    const older = Array.from({ length: 10 }, (_, index) => ({
      version: `2026.10.${index}`,
      date: '2026-10-10',
      entries: [],
    }));
    render(<ChangelogPage data={{ ...data, releases: [...older, ...data.releases] }} />);
    expect(screen.queryByText('2026.10.0')).toBeNull();
    expect(screen.queryByText('Aktualizace automatických kontrol.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Zobrazit starší verze' }));
    expect(screen.getByText('2026.10.0')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Zobrazit interní' }));
    expect(screen.getByText('Aktualizace automatických kontrol.')).toBeTruthy();
    expect(window.location.search).toContain('internal=1');
  });
});

it('dismisses the new-version badge when opened and restores it on upgrade', () => {
  const { rerender } = render(<ChangelogLink version="2026.12.0" active={false} />);
  const nav = screen.getByRole('navigation', { name: 'Informace o HomeBrainu' });
  expect(within(nav).getByText('Nové')).toBeTruthy();
  expect(within(nav).getByRole('link').getAttribute('href')).toBe(path);

  rerender(<ChangelogLink version="2026.12.0" active />);
  expect(within(nav).queryByText('Nové')).toBeNull();
  expect(window.localStorage.getItem('homebrain.changelog.seen-version')).toBe('2026.12.0');
  rerender(<ChangelogLink version="2026.12.0" active={false} />);
  expect(within(nav).queryByText('Nové')).toBeNull();
  rerender(<ChangelogLink version="2026.12.1" active={false} />);
  expect(within(nav).getByText('Nové')).toBeTruthy();
});
