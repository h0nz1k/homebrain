import { createEntityStore } from '@homebrain/ha-client';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { setServerApiFactory } from '../api.js';
import { fmtPct, printerSupplyWarning } from '../format.js';
import { createMockServerApi, createMockSnapshot } from '../mock.js';
import { coincidentTonerNote, PrinterCard } from './PrinterCard.js';
import ServerView from './ServerView.js';

afterEach(cleanup);

it.each([
  ['idle', 'Nečinná'],
  ['printing', 'Tiskne'],
  ['stopped', 'Zastavená'],
  [null, 'Stav nedostupný'],
] as const)('zobrazí stav %s a zprávu tiskárny', (state, label) => {
  const item = createMockSnapshot('printer-ok').printers![0]!;
  render(<PrinterCard item={{ ...item, state, message: 'Doplňte papír.' }} api={null} />);
  expect(screen.getByText(label)).toBeTruthy();
  expect(screen.getByText('Doplňte papír.')).toBeTruthy();
});

it('ukáže shodné varování v kartě i souhrnu, historii a maskované údaje', async () => {
  setServerApiFactory(() => createMockServerApi({ scenario: 'printer-low' }));
  render(<ServerView store={createEntityStore()} bindings={{}} />);
  const card = await screen.findByTestId('server-printer-card');
  const alert = 'Dochází toner: Azurová (8\u00a0%)';
  expect(within(card).getByText(alert, { normalizer: (text) => text }).textContent).toBe(alert);
  expect(screen.getByTestId('server-headline').textContent).toBe(alert);
  fireEvent.click(screen.getByTestId('server-hero-fix'));
  expect(document.activeElement).toBe(card);
  expect(within(card).getByRole('meter', { name: 'Azurová' }).getAttribute('aria-valuenow')).toBe(
    '8',
  );
  expect(card.querySelector('[data-supply-color="cyan"][data-warning]')).toBeTruthy();
  expect(card.querySelector('[data-supply-color="magenta"][data-warning]')).toBeNull();
  expect(await within(card).findByText(/Za 30\s+dní/)).toBeTruthy();
  expect(within(card).getByText('142')).toBeTruthy();
  expect(within(card).getByTestId('server-printer-trend')).toBeTruthy();
  expect(within(card).getByText('…0001')).toBeTruthy();
  expect(within(card).queryByText('TEST0001')).toBeNull();
});

it('zvýrazní hladinu 15 % v dlaždici i bez varování tiskárny', () => {
  const item = createMockSnapshot('printer-ok').printers![0]!;
  const toner = { ...item.toners[0]!, level: 15, is_low: false };
  const { container } = render(<PrinterCard item={{ ...item, toners: [toner] }} api={null} />);
  expect(container.querySelector('.srv-printer-toners li[data-warning]')).toBeTruthy();
});

it('skryje chybějící počítadla a dobu běhu', () => {
  const item = createMockSnapshot('printer-ok').printers![0]!;
  render(<PrinterCard item={{ ...item, counters: { total: null }, uptime: null }} api={null} />);
  expect(screen.queryByText('Vytištěné strany')).toBeNull();
  expect(screen.queryByText('Doba běhu')).toBeNull();
});

it('bez tiskárny se karta nezobrazí', async () => {
  setServerApiFactory(() => createMockServerApi());
  render(<ServerView store={createEntityStore()} bindings={{}} />);
  await screen.findByTestId('server-headline');
  expect(screen.queryByTestId('server-printer-card')).toBeNull();
});

it('formátuje procenta s nezlomitelnou mezerou a rozlišuje inkoust', () => {
  expect(fmtPct(8.2)).toBe('8\u00a0%');
  expect(printerSupplyWarning('Černá', 0, 'ink-cartridge')).toBe(
    'Dochází inkoust: Černá (0\u00a0%)',
  );
});

it('pojmenuje náplně se shodnou hladinou a různé hladiny nechá bez poznámky', () => {
  const { toners } = createMockSnapshot('printer-ok').printers![0]!;
  const levels = (values: (number | null)[]) =>
    toners.map((toner, index) => ({ ...toner, level: values[index] ?? null }));
  const labels = toners.map(({ label }) => label);
  expect(coincidentTonerNote(levels([40, 70, 70, 70]))).toBe(
    `${labels[1]}, ${labels[2]} a ${labels[3]}: shodně ${fmtPct(70)}`,
  );
  expect(coincidentTonerNote(levels([40, 8, 70, 60]))).toBeUndefined();
  expect(coincidentTonerNote(levels([null, null, 70, 60]))).toBeUndefined();
});
