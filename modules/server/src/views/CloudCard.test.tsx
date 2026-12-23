/**
 * Component tests for the cloud backup section (Google Drive).
 * Uses @testing-library/react; no jest-dom – assertions via textContent/getAttribute.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { ModuleViewProps } from '@homebrain/ha-client';
import { setServerApiFactory } from '../api.js';
import { createMockServerApi, createMockSnapshot, type CloudScenario } from '../mock.js';
import type { CloudItem } from '../types.js';
import { CloudSection } from './CloudCard.js';
import ServerView from './ServerView.js';

afterEach(cleanup);

const NB = '\xa0';
const NOW = Date.parse('2026-12-20T11:00:00Z');

async function show(scenario: CloudScenario) {
  setServerApiFactory(() => createMockServerApi({ scenario }));
  render(<ServerView {...({ connection: {} } as unknown as ModuleViewProps)} />);
  await screen.findByTestId('server-hero');
}

/** A fixed, hand-written location so times and ages do not depend on the clock. */
function location(overrides: Partial<CloudItem> = {}): CloudItem {
  const base = createMockSnapshot('cloud-ok').cloud!.items[0]!;
  return {
    ...base,
    storage: { ...base.storage, updated_at: '2026-12-20T09:00:00Z' },
    backups: {
      ...base.backups,
      read_at: '2026-12-20T10:48:00Z',
      next: '2026-12-21T04:12:00Z',
      last: {
        date: '2026-12-20T04:12:00Z',
        size_bytes: 1.21 * 1024 ** 3,
        encrypted: true,
        age_hours: 6.8,
      },
    },
    ...overrides,
  };
}

const text = (testId: string) => screen.getByTestId(testId).textContent;

describe('CloudSection – fakta', () => {
  it('ukáže úložiště, zálohy, stav i v pořádku a odkaz na složku', () => {
    render(<CloudSection item={location()} timeZone="Europe/Prague" now={NOW} />);
    expect(text('server-cloud-name')).toBe('Google Drive');
    expect(text('server-cloud-status')).toContain('V pořádku');
    expect(text('server-cloud-lines')).toBe('Zálohy jsou v pořádku');
    expect(text('server-cloud-percent')).toBe(`42${NB}%`);
    expect(text('server-cloud-used')).toBe(`42,3${NB}GiB z${NB}100${NB}GiB`);
    expect(text('server-cloud-free')).toBe(`57,7${NB}GiB`);
    expect(text('server-cloud-backups-size')).toBe(`16,9${NB}GiB`);
    expect(text('server-cloud-storage-age')).toBe(`Údaje před 2${NB}hodinami`);
    expect(text('server-cloud-last')).toBe(`dnes v${NB}5:12před 6${NB}hodinami`);
    expect(text('server-cloud-size')).toBe(`1,21${NB}GiB`);
    expect(text('server-cloud-encrypted')).toBe('Šifrovaná');
    expect(text('server-cloud-copies')).toBe(`14${NB}z${NB}14${NB}kopií`);
    expect(text('server-cloud-next')).toBe(`zítra v${NB}5:12`);
    expect(text('server-cloud-backups-age')).toBe(`Stav ověřen před 12${NB}minutami`);
    const meter = screen.getByRole('meter', { name: 'Zaplnění Google Drive' });
    expect(meter.getAttribute('aria-valuenow')).toBe('42');
    const link = screen.getByTestId('server-cloud-link');
    expect(link.getAttribute('href')).toBe(
      'https://drive.google.com/drive/folders/demo-folder-0001',
    );
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link.textContent).toBe('Otevřít na Disku');
    expect(screen.getByTestId('server-cloud-section').id).toBe('server-cloud-cloud-demo-01');
  });

  it('nedůvěryhodný odkaz nevykreslí', () => {
    render(<CloudSection item={location({ url: 'http://drive.google.com/x' })} now={NOW} />);
    expect(screen.queryByTestId('server-cloud-link')).toBeNull();
  });

  it('účet bez limitu ukáže jen využité místo, bez pruhu a procent', () => {
    const base = location();
    render(
      <CloudSection
        item={{
          ...base,
          storage: { ...base.storage, total_bytes: null, free_bytes: null, percent: null },
        }}
        now={NOW}
      />,
    );
    expect(text('server-cloud-used')).toBe(`42,3${NB}GiB`);
    expect(text('server-cloud-free')).toBe('Bez limitu');
    expect(screen.queryByRole('meter')).toBeNull();
    expect(screen.queryByTestId('server-cloud-percent')).toBeNull();
  });

  it('stará a nedostupná data úložiště jsou označená', () => {
    const base = location();
    const { rerender } = render(
      <CloudSection
        item={{
          ...base,
          storage: { ...base.storage, state: 'stale', updated_at: '2026-12-19T21:00:00Z' },
        }}
        now={NOW}
      />,
    );
    const age = screen.getByTestId('server-cloud-storage-age');
    expect(age.textContent).toBe(`Údaje jsou staré 14${NB}hodin`);
    expect(age.hasAttribute('data-stale')).toBe(true);
    rerender(
      <CloudSection
        item={{ ...base, storage: { ...base.storage, state: 'unavailable', used_bytes: null } }}
        now={NOW}
      />,
    );
    expect(text('server-cloud-storage-note')).toBe('Údaje o úložišti nejsou k dispozici');
    expect(screen.queryByRole('meter')).toBeNull();
  });

  it('bez retence ukáže počet kopií, bez plánu „Není naplánovaná“', () => {
    const base = location();
    render(
      <CloudSection
        item={{ ...base, backups: { ...base.backups, copies: 3, retention: null, next: null } }}
        now={NOW}
      />,
    );
    expect(text('server-cloud-copies')).toBe(`3${NB}kopie`);
    expect(text('server-cloud-next')).toBe('Není naplánovaná');
  });

  it('umístění mimo cíle záloh je jen informace bez příští zálohy', () => {
    const base = location();
    render(
      <CloudSection
        item={{
          ...base,
          status: 'info',
          issues: [{ kind: 'cloud_not_target', level: 'info', value: null }],
          backups: { ...base.backups, target: false, last: null, copies: 0 },
        }}
        now={NOW}
      />,
    );
    expect(text('server-cloud-status')).toContain('Bez záloh');
    expect(text('server-cloud-lines')).toBe('Automatické zálohy se na Google Drive neukládají');
    expect(screen.queryByTestId('server-cloud-next')).toBeNull();
    expect(screen.getByTestId('server-cloud-card').hasAttribute('data-tone')).toBe(false);
  });

  it('chyba umístění má srozumitelnou větu místo faktů', () => {
    const base = location();
    render(
      <CloudSection
        item={{
          ...base,
          status: 'warning',
          issues: [{ kind: 'cloud_agent_error', level: 'warning', value: null }],
          backups: { ...base.backups, state: 'error', last: null, copies: null },
        }}
        now={NOW}
      />,
    );
    expect(text('server-cloud-backups-note')).toBe('Google Drive neodpovídá, zálohy nelze ověřit');
    expect(screen.queryByTestId('server-cloud-last')).toBeNull();
  });
});

describe('CloudSection – stavy z mocku ve stránce', () => {
  it('cloud-ok: sekce je za NAS a před tiskárnou, souhrn má dlaždici', async () => {
    await show('cloud-ok');
    const section = screen.getByTestId('server-cloud-section');
    const nas = screen.getByTestId('server-nas-section');
    const printer = screen.getByTestId('server-printer-card');
    expect(nas.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      section.compareDocumentPosition(printer) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(text('server-headline')).toBe('V pořádku');
    expect(text('server-hero-devices')).toContain(`5${NB}zařízení`);
    const tile = screen.getByTestId('server-device-tile-cloud');
    expect(tile.getAttribute('aria-label')).toBe('Google Drive, V pořádku');
    expect(tile.textContent).toContain(`Zaplněno${NB}42${NB}%`);
    expect(tile.textContent).toMatch(/Záloha (dnes|včera) v\xa05:12/);
    expect(screen.getByTestId('server-device-tile-host').textContent).toContain('V pořádku');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Infrastruktura');
  });

  it('cloud-stale: varování v kartě, v souhrnu i ve verdiktu, hostitel zůstává v pořádku', async () => {
    await show('cloud-stale');
    const sentence = `Záloha na Google Drive je stará 41${NB}hodin`;
    expect(text('server-headline')).toBe(sentence);
    expect(text('server-cloud-lines')).toBe(sentence);
    expect(text('server-cloud-status')).toContain('Pozor');
    expect(screen.getByTestId('server-cloud-card').getAttribute('data-tone')).toBe('warn');
    expect(text('server-cloud-copies')).toBe(`13${NB}z${NB}14${NB}kopií`);
    expect(screen.getByTestId('server-device-tile-cloud').getAttribute('data-tone')).toBe('warn');
    expect(screen.getByTestId('server-device-tile-host').hasAttribute('data-tone')).toBe(false);
    expect(text('server-hero-devices')).toContain('1 potřebuje pozornost');
  });

  it('cloud-missing: kritický stav a „Žádná“ záloha', async () => {
    await show('cloud-missing');
    expect(text('server-headline')).toBe('Na Google Drive není žádná záloha');
    expect(text('server-cloud-status')).toContain('Kritické');
    expect(text('server-cloud-last')).toBe('Žádná');
    expect(text('server-cloud-copies')).toBe(`0${NB}z${NB}14${NB}kopií`);
    expect(screen.queryByTestId('server-cloud-size')).toBeNull();
    expect(screen.getByTestId('server-device-tile-cloud').textContent).toContain('Žádná záloha');
  });

  it('cloud-storage-warn: zaplnění je varování, zálohy v pořádku', async () => {
    await show('cloud-storage-warn');
    expect(text('server-headline')).toBe(`Google Drive je zaplněný na${NB}88${NB}%`);
    expect(text('server-cloud-lines')).toContain('Zálohy jsou v pořádku');
    expect(screen.getByRole('meter', { name: 'Zaplnění Google Drive' }).dataset['tone']).toBe(
      'warn',
    );
  });

  it('cloud-unencrypted: nešifrovaná záloha je varování', async () => {
    await show('cloud-unencrypted');
    expect(text('server-cloud-encrypted')).toBe('Nešifrovaná');
    expect(text('server-headline')).toBe('Poslední záloha na Google Drive není šifrovaná');
  });

  it('cloud-running: probíhající záloha a předchozí dál posuzovaná', async () => {
    await show('cloud-running');
    expect(text('server-cloud-running')).toBe('Záloha právě probíhá');
    expect(text('server-cloud-last')).toContain(`před 24${NB}hodinami`);
    expect(text('server-cloud-status')).toContain('V pořádku');
  });

  it('cloud-loading: načítání bez varování', async () => {
    await show('cloud-loading');
    expect(text('server-cloud-backups-note')).toBe('Načítám stav záloh');
    expect(text('server-cloud-status')).toContain('Načítám');
    expect(text('server-headline')).toBe('V pořádku');
    expect(text('server-cloud-used')).toContain('GiB');
  });

  it('cloud-error: neznámý stav a jedno varování', async () => {
    await show('cloud-error');
    expect(text('server-cloud-backups-note')).toBe('Stav záloh nelze zjistit');
    expect(text('server-headline')).toBe(`Stav záloh na Google Drive nelze zjistit už 7${NB}hodin`);
    expect(screen.getByTestId('server-cloud-lines').children.length).toBe(1);
  });

  it('cloud-nolimit: jen využité místo', async () => {
    await show('cloud-nolimit');
    expect(text('server-cloud-free')).toBe('Bez limitu');
    expect(text('server-cloud-used')).toBe(`412${NB}GiB`);
  });

  it('cloud-off: žádná sekce ani dlaždice', async () => {
    await show('cloud-off');
    expect(screen.queryByTestId('server-cloud-section')).toBeNull();
    expect(screen.queryByTestId('server-device-tile-cloud')).toBeNull();
    expect(screen.getByTestId('server-nas-section')).toBeTruthy();
    expect(text('server-hero-devices')).toContain(`4${NB}zařízení`);
  });
});
