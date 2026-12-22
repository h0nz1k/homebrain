import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ModuleViewProps } from '@homebrain/ha-client';
import { setServerApiFactory } from '../api.js';
import { createMockServerApi, createMockSnapshot, type ServerScenario } from '../mock.js';
import type { ProxmoxGuest } from '../types.js';
import ServerView from './ServerView.js';

const NB = '\u00a0';
afterEach(cleanup);

function show(scenario: ServerScenario) {
  setServerApiFactory(() => createMockServerApi({ scenario }));
  render(<ServerView {...({ connection: {} } as unknown as ModuleViewProps)} />);
}

describe('ServerView', () => {
  it('načítá se skeletonem a pak ukáže verdikt a dlaždice zařízení', async () => {
    show('ok');
    expect(screen.getByTestId('server-loading')).toBeTruthy();
    expect((await screen.findByTestId('server-headline')).textContent).toBe('V pořádku');
    // No hero rings (removed in by-device layout)
    expect(screen.queryByTestId('server-rings')).toBeNull();
  });

  it('host sekce obsahuje dlaždice CPU/RAM/Teploty/Síť a Disky', async () => {
    show('ok');
    await screen.findByTestId('server-headline');
    for (const id of ['cpu', 'ram', 'temp', 'net'])
      expect(screen.getByTestId(`server-tile-${id}`)).toBeTruthy();
    const hostSection = screen.getByTestId('server-host-section');
    expect(hostSection.contains(screen.getByTestId('server-tile-cpu'))).toBe(true);
    expect(hostSection.contains(screen.getByTestId('server-disks'))).toBe(true);
    expect(screen.getAllByTestId('server-disk')).toHaveLength(2);
    expect(screen.queryByText('/boot/efi')).toBeNull();
  });

  it('dlaždice zařízení jsou v pořadí host → hosté → NAS', async () => {
    show('nas-ok');
    await screen.findByTestId('server-headline');
    const hostTile = screen.getByTestId('server-device-tile-host');
    const nasTile = screen.getByTestId('server-device-tile-nas-0');
    expect(hostTile).toBeTruthy();
    expect(nasTile).toBeTruthy();
    // Host tile comes before NAS in DOM
    expect(
      hostTile.compareDocumentPosition(nasTile) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('dlaždice zařízení v proxmox-ok: host → hosté → bez NAS', async () => {
    show('proxmox-ok');
    await screen.findByTestId('server-headline');
    expect(screen.getByTestId('server-device-tile-host')).toBeTruthy();
    expect(screen.getByTestId('server-device-tile-guests')).toBeTruthy();
    expect(screen.queryByTestId('server-device-tile-nas-0')).toBeNull();
    // Host tile before guests in DOM
    const hostTile = screen.getByTestId('server-device-tile-host');
    const guestsTile = screen.getByTestId('server-device-tile-guests');
    expect(
      hostTile.compareDocumentPosition(guestsTile) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('klik na dlaždici hosta zavolá scroll na sekci server-host', async () => {
    show('nas-ok');
    await screen.findByTestId('server-headline');
    const hostSection = screen.getByTestId('server-host-section');
    const scroll = vi.fn();
    hostSection.scrollIntoView = scroll;
    fireEvent.click(screen.getByTestId('server-device-tile-host'));
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(hostSection);
  });

  it('klik na dlaždici NAS zavolá scroll na sekci server-nas-section', async () => {
    show('nas-ok');
    await screen.findByTestId('server-headline');
    const nasSection = screen.getByTestId('server-nas-section');
    const scroll = vi.fn();
    nasSection.scrollIntoView = scroll;
    fireEvent.click(screen.getByTestId('server-device-tile-nas-0'));
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(nasSection);
  });

  it('název NAS se zobrazí jen jednou v sekci NAS', async () => {
    show('nas-ok');
    await screen.findByTestId('server-headline');
    const names = screen.getAllByTestId('server-nas-name');
    // Only the section header has server-nas-name (NasCard header is hidden)
    expect(names).toHaveLength(1);
    expect(names[0]!.textContent).toBe('DS-TEST');
  });

  it('pozor na paměť obarví hero i dlaždici RAM', async () => {
    show('warn');
    expect((await screen.findByTestId('server-headline')).textContent).toBe(`Paměť 87${NB}%`);
    expect(screen.getByTestId('server-tile-ram').getAttribute('data-tone')).toBe('warn');
  });

  it('nedostupný server je klidný stav bez dlaždic zařízení', async () => {
    show('down');
    expect((await screen.findByTestId('server-headline')).textContent).toBe('Server nedostupný');
    expect(screen.queryByTestId('server-tile-cpu')).toBeNull();
    expect(screen.queryByTestId('server-devices-card')).toBeNull();
  });

  it('bez Glances API vysvětlí, odkud se berou VM', async () => {
    show('noapi');
    expect((await screen.findByTestId('server-vms-note')).textContent).toBe(
      'Virtuální stroje se zobrazí po zapnutí webového serveru Glances.',
    );
    expect(screen.queryByTestId('server-vms')).toBeNull();
  });

  it('při chybějících údajích o discích a teplotách ukáže stručné vysvětlení', async () => {
    setServerApiFactory(() => ({
      ...createMockServerApi(),
      get: async () => ({
        ...createMockSnapshot(),
        disks: [],
        swap: undefined,
        temperatures: { cpu_max: null, composite: null, sensors: [] },
      }),
    }));
    render(<ServerView {...({ connection: {} } as unknown as ModuleViewProps)} />);
    expect((await screen.findByTestId('server-disks-note')).textContent).toBe(
      'Údaje o discích nejsou k dispozici – Glances neposílá data',
    );
    expect(screen.getByTestId('server-temperatures-note').textContent).toBe(
      'Teploty nejsou k dispozici – Glances neposílá data',
    );
    expect(screen.queryByTestId('server-disks')).toBeNull();
    expect(screen.queryByTestId('server-tile-temp')).toBeNull();
  });

  it('nepřipojené Glances = prázdný stav', async () => {
    show('unconfigured');
    expect((await screen.findByText('Glances nenalezeno')).tagName).toBe('H2');
  });
});

describe('Proxmox VE', () => {
  it('jedna karta hostitele: Proxmox · pve, zátěž, disk I/O, úložiště a záloha', async () => {
    show('proxmox-ok');
    expect((await screen.findByTestId('server-headline')).textContent).toBe(
      `1 upozornění · ha-vm má plnou paměť (93${NB}%)`,
    );
    const hero = screen.getByTestId('server-hero');
    expect(hero.getAttribute('data-server-state')).toBe('warn');
    // Hero meta removed (Refs #208 item 1): node info lives in host section header, not hero
    expect(
      screen.getByTestId('server-hero').querySelector('[data-testid="server-host-meta"]'),
    ).toBeNull();
    expect(screen.getByTestId('server-node-state').textContent).toBe(' · Připojen');
    expect(screen.queryByTestId('server-proxmox-node')).toBeNull();
    // Zátěž (item 5a): now in CPU tile sub line with data-testid="server-host-load"
    expect(screen.getByTestId('server-host-load').textContent).toContain(`1,2 na 4 jádra`);
    expect(screen.getByTestId('server-host-load').getAttribute('data-tone')).toBeNull();
    // Disk I/O (item 5c): one-liner inside Disky a úložiště card
    const diskioEl = screen.getByTestId('server-host-diskio');
    expect(diskioEl.textContent).toContain(`čtení`);
    expect(diskioEl.textContent).toContain(`2,4`);
    expect(diskioEl.textContent).toContain(`zápis`);
    expect(diskioEl.textContent).toContain(`862`);
    // Záloha (item 5b): removed from host facts dl; backup card still present
    expect(screen.queryByTestId('server-host-backup')).toBeNull();
    const storages = screen.getAllByTestId('server-proxmox-storage');
    expect(storages).toHaveLength(2);
    // Storages are inside host section (now in Disky a úložiště card)
    const hostSection = screen.getByTestId('server-host-section');
    expect(hostSection.contains(storages[0]!)).toBe(true);
    expect(storages.some((row) => row.textContent?.includes('pve'))).toBe(false);
    // Consumers (item 5d): moved into guests card
    expect(screen.getByTestId('server-host-consumers').textContent).toBe(
      `Kdo vytěžuje hostitelepodíl na CPU hostitele (4 jádra)web 31${NB}%ha-vm 7${NB}%db 5${NB}%`,
    );
    expect(screen.queryByTestId('server-vms')).toBeNull();
    // „Co s tím\" focuses the guest row
    fireEvent.click(screen.getByTestId('server-hero-fix'));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^ha-vm, VM 101/ }));
    expect(screen.getByTestId('server-backup-run').textContent).toBe('úspěšný');
    expect(screen.getByTestId('server-backup-age').textContent).toBe('dnes');
    expect(screen.queryByTestId('server-backup-stale')).toBeNull();
  });

  it('hosté: běžící podle CPU, VM s guest diskem, rychlost sítě, vypnutý na konci', async () => {
    show('proxmox-ok');
    await screen.findByTestId('server-headline');
    const guests = screen.getAllByTestId('server-proxmox-guest');
    expect(guests.map((row) => row.querySelector('b')?.textContent)).toEqual([
      'web',
      'ha-vm',
      'db',
      'backup-ct',
      'lab',
    ]);
    const [web, ha, db, backup, lab] = guests;
    expect(web!.textContent).toContain(`VM 102`);
    expect(web!.textContent).toContain(`31${NB}% · 4${NB}vCPU`);
    expect(web!.textContent).toContain(`45${NB}%${NB}plno · 35,2${NB}GiB${NB}volno`);
    expect(web!.textContent).toContain(`↓${NB}640${NB}kB/s ↑${NB}150${NB}kB/s`);
    expect(web!.textContent).toContain(`běží 36${NB}dní`);
    const ram = ha!.querySelector('.srv-gm[data-tone="warn"]');
    expect(ram?.textContent).toContain(`3,7${NB}GiB z 4,0${NB}GiB`);
    expect(ram?.querySelector('[data-testid="server-guest-flag"]')?.textContent).toBe('plná');
    expect(ha!.querySelectorAll('[data-testid="server-guest-flag"]')).toHaveLength(1);
    expect(db!.textContent).toContain(`CT 103`);
    expect(db!.textContent).toContain(`9,3${NB}GiB z 30,0${NB}GiB`);
    expect(backup!.textContent).toContain('měří se…');
    expect(lab!.getAttribute('data-stopped')).toBe('true');
    expect(lab!.querySelector('[data-testid="server-guest-metrics"]')).toBeNull();
    expect(lab!.textContent).toContain(`2${NB}vCPU · 4,0${NB}GiB RAM · přiděleno 32,0${NB}GiB`);
    expect(
      guests.map((row) => row.querySelector('[data-testid="server-guest-state"]')?.textContent),
    ).toEqual(['Běží', 'Běží', 'Běží', 'Běží', 'Vypnuto']);
  });

  it('klepnutí na hosta otevře detail s grafy CPU a RAM za 24 h', async () => {
    show('proxmox-ok');
    await screen.findByTestId('server-headline');
    fireEvent.click(screen.getByRole('button', { name: /^ha-vm, VM 101/ }));
    const sheet = screen.getByTestId('server-guest-sheet');
    expect(sheet.textContent).toContain('Virtuální stroj · VM 101');
    expect(screen.getByTestId('server-guest-cpu').textContent).toBe(
      `14${NB}% · 2${NB}vCPU7${NB}% celého hostitele`,
    );
    expect(screen.getByTestId('server-guest-disk').textContent).toBe(
      `68${NB}%${NB}plno · 10,2${NB}GiB${NB}volno`,
    );
    const cpuTrend = await screen.findByTestId('server-guest-trend-cpu');
    const memTrend = screen.getByTestId('server-guest-trend-memory');
    expect([...memTrend.querySelectorAll('line')].map((l) => l.getAttribute('y1'))).toEqual([
      '0',
      '32',
    ]);
    expect(memTrend.getAttribute('data-tone')).toBe('warn');
    expect(cpuTrend.getAttribute('data-tone')).toBeNull();
    expect(screen.getByTestId('server-guest-trend-memory-now').textContent).toBe(`93${NB}%`);
    expect(screen.getByTestId('server-guest-trend-cpu-now').textContent).toBe(`14${NB}%`);
    fireEvent.click(screen.getByRole('button', { name: 'Zavřít' }));
    expect(screen.queryByTestId('server-guest-sheet')).toBeNull();
  });

  const diskMetric = (row: HTMLElement) =>
    [...row.querySelectorAll<HTMLElement>('.srv-gm')].find((m) =>
      m.querySelector('small')?.textContent?.startsWith('Disk'),
    );

  it('VM s diskem zevnitř VM: pruh jako u CT, volno a poznámka v detailu', async () => {
    show('proxmox-ok');
    await screen.findByTestId('server-headline');
    const web = screen.getByRole('button', { name: /^web, VM 102/ });
    const db = screen.getByRole('button', { name: /^db, CT 103/ });
    const vmDisk = diskMetric(web);
    expect(vmDisk?.textContent).toBe(`Disk45${NB}%${NB}plno · 35,2${NB}GiB${NB}volno`);
    expect(vmDisk?.querySelector('.srv-bar')?.getAttribute('data-tone')).toBe('ok');
    expect(vmDisk?.querySelector('.srv-bar i')?.getAttribute('style')).toContain('width: 45%');
    expect(diskMetric(db)?.querySelector('.srv-bar')?.getAttribute('data-tone')).toBe('ok');
    expect(diskMetric(db)?.textContent).toBe(`Disk9,3${NB}GiB z 30,0${NB}GiB`);

    fireEvent.click(web);
    expect(screen.getByTestId('server-guest-disk').textContent).toBe(
      `45${NB}%${NB}plno · 35,2${NB}GiB${NB}volno`,
    );
    const meter = screen.getByRole('meter', { name: 'Zaplnění disku' });
    expect(meter.getAttribute('aria-valuenow')).toBe('45');
    expect(meter.getAttribute('aria-valuemin')).toBe('0');
    expect(meter.getAttribute('aria-valuemax')).toBe('100');
    expect(screen.getByTestId('server-guest-disk-source').textContent).toBe('údaj zevnitř VM');
    expect(screen.queryByTestId('server-guest-disk-hint')).toBeNull();
  });

  it('VM jen se senzorem volna nebo jen procenta: text bez „z X GiB“, pruh jen z procenta', async () => {
    const snapshot = createMockSnapshot('proxmox-ok');
    const disk: Record<string, Partial<ProxmoxGuest>> = {
      web: { disk_percent: null, disk_level: 'unknown' },
      'ha-vm': { disk_free_bytes: null },
    };
    const guests = snapshot.proxmox!.guests.map((g) => ({ ...g, ...disk[g.name] }));
    setServerApiFactory(() => ({
      ...createMockServerApi({ scenario: 'proxmox-ok' }),
      get: async () => ({ ...snapshot, proxmox: { ...snapshot.proxmox!, guests } }),
    }));
    render(<ServerView {...({ connection: {} } as unknown as ModuleViewProps)} />);
    await screen.findByTestId('server-headline');
    const web = diskMetric(screen.getByRole('button', { name: /^web, VM 102/ }));
    expect(web?.textContent).toBe(`Disk35,2${NB}GiB${NB}volno`);
    expect(web?.querySelector('.srv-bar')).toBeNull();
    const ha = diskMetric(screen.getByRole('button', { name: /^ha-vm, VM 101/ }));
    expect(ha?.textContent).toBe(`Disk68${NB}%${NB}plno`);
    expect(ha?.querySelector('.srv-bar i')?.getAttribute('style')).toContain('width: 68%');
  });

  it('VM bez přiřazeného senzoru: disk neznámé s přidělenou velikostí a nápověda', async () => {
    show('proxmox-vm-no-assign');
    await screen.findByTestId('server-headline');
    const worker = screen.getByRole('button', { name: /^worker, VM 106/ });
    const metric = diskMetric(worker);
    expect(metric?.textContent).toBe(`Diskneznámé · přiděleno 20,0${NB}GiB`);
    expect(metric?.querySelector('.srv-bar')).toBeNull();

    fireEvent.click(worker);
    expect(screen.getByTestId('server-guest-disk').textContent).toBe(
      `neznámé · přiděleno 20,0${NB}GiB`,
    );
    expect(screen.getByTestId('server-guest-disk-hint').textContent).toBe(
      'Přiřaď senzor v nastavení modulu Infrastruktura',
    );
    expect(screen.queryByTestId('server-guest-disk-source')).toBeNull();
    expect(screen.queryByRole('meter', { name: 'Zaplnění disku' })).toBeNull();
  });

  it('disk VM nad prahem: varování na řádku i v hlavičce (počet + nejhorší)', async () => {
    show('proxmox-guest-disk-warn');
    const headline = await screen.findByTestId('server-headline');
    expect(headline.textContent).toBe(`2 upozornění · ha-vm má plnou paměť (93${NB}%)`);
    const hero = screen.getByTestId('server-hero');
    expect(hero.getAttribute('data-server-state')).toBe('warn');
    expect(hero.textContent).toContain(`web má plný disk (87${NB}%)`);
    const metric = diskMetric(screen.getByRole('button', { name: /^web, VM 102/ }));
    expect(metric?.getAttribute('data-tone')).toBe('warn');
    expect(metric?.querySelector('[data-testid="server-guest-flag"]')?.textContent).toBe('plný');
    expect(metric?.textContent).toContain(`87${NB}%${NB}plno · 8,3${NB}GiB${NB}volno`);
  });

  it('zátěž nad počtem jader = pozor v hero i v kartě hostitele', async () => {
    show('proxmox-load');
    expect((await screen.findByTestId('server-headline')).textContent).toBe(`Zátěž 4,7 na 4 jádra`);
    expect(screen.getByTestId('server-host-load').getAttribute('data-tone')).toBe('warn');
    expect(screen.getByTestId('server-host-load').textContent).toContain('5,31 / 4,92 / 4,70');
    const cpu = screen.getAllByTestId('server-proxmox-guest')[0]!;
    expect(cpu.querySelector('.srv-gm[data-tone="warn"]')?.textContent).toContain('97');
  });

  it('bez Glances ukáže CPU, RAM z Proxmoxu a žádné kruhy v hero', async () => {
    show('proxmox-noglances');
    expect((await screen.findByTestId('server-headline')).textContent).toBe(
      `1 upozornění · ha-vm má plnou paměť (93${NB}%)`,
    );
    expect(screen.getByTestId('server-glances-down').textContent).toContain('z Proxmoxu');
    // No hero rings in new by-device layout
    expect(screen.queryByTestId('server-rings')).toBeNull();
    expect(screen.queryByTestId('server-tile-cpu')).toBeNull();
    expect(screen.getAllByTestId('server-proxmox-guest')).toHaveLength(5);
    // Device tiles show host + guests
    expect(screen.getByTestId('server-device-tile-host')).toBeTruthy();
    expect(screen.getByTestId('server-device-tile-guests')).toBeTruthy();
  });

  it('host sekce má v záhlaví název hostitele a dlaždice patří do host sekce', async () => {
    show('nas-crit');
    const section = await screen.findByTestId('server-host-section');
    // Section header h2 has the host name
    const h2 = section.querySelector('h2');
    expect(h2?.textContent).toBeTruthy();
    expect(section.contains(screen.getByTestId('server-tile-cpu'))).toBe(true);
    expect(section.contains(screen.getByTestId('server-disks'))).toBe(true);
    const temp = screen.getByTestId('server-tile-temp');
    expect(temp.querySelector('.srv-value')?.textContent).toMatch(/^max\s\d+\s°C$/);
  });

  it('bez integrace ponechá odhad z Glances ve vlastní sekci hostů', async () => {
    show('proxmox-off');
    expect(await screen.findByTestId('server-vms')).toBeTruthy();
    expect(screen.queryByTestId('server-proxmox')).toBeNull();
  });

  it('při výpadku Proxmoxu zachová metriky Glances', async () => {
    show('proxmox-down');
    expect(await screen.findByText('Proxmox nedostupný')).toBeTruthy();
    expect(screen.getByTestId('server-tile-cpu')).toBeTruthy();
    expect(screen.queryByTestId('server-vms')).toBeNull();
  });

  it('propíše neúspěšnou zálohu do verdiktu', async () => {
    show('proxmox-backup-failed');
    expect((await screen.findByTestId('server-headline')).textContent).toBe('Záloha selhala');
    expect(screen.getByTestId('server-backup-run').textContent).toBe('selhal');
    expect(screen.getByTestId('server-backup-title').textContent).toBe('Poslední záloha selhala');
    expect(screen.getByTestId('server-backup-stale').textContent).toBe('Pozor');
  });

  it('zastaralou zálohu ukáže relativně i absolutně a propíše do verdiktu', async () => {
    show('proxmox-backup-stale');
    expect((await screen.findByTestId('server-headline')).textContent).toBe(
      `Poslední záloha je stará 395${NB}dní`,
    );
    const card = screen.getByTestId('server-proxmox-backup');
    expect(card.getAttribute('data-tone')).toBe('crit');
    expect(screen.getByTestId('server-backup-age').textContent).toBe(`před 395${NB}dny`);
    expect(card.querySelector('time')?.getAttribute('dateTime')).toBeTruthy();
    expect(card.textContent).toContain(`17${NB}s`);
    expect(screen.getByTestId('server-backup-run').textContent).toBe('úspěšný');
    expect(screen.getByTestId('server-backup-title').textContent).toBe(
      'Poslední záloha je zastaralá',
    );
    expect(screen.getByTestId('server-backup-stale').textContent).toBe('Kritické');
    const warning = screen.getByTestId('server-backup-warning').textContent;
    expect(warning).toContain(`Poslední záloha je stará 395${NB}dní`);
    expect(warning).toContain('Zkontroluj plán záloh v Proxmoxu.');
  });

  it('„Co s tím" v hero odscrolluje na kartu zálohy a předá jí focus', async () => {
    show('proxmox-backup-stale');
    const fix = await screen.findByTestId('server-hero-fix');
    const card = screen.getByTestId('server-proxmox-backup');
    const scroll = vi.fn();
    card.scrollIntoView = scroll;
    fireEvent.click(fix);
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(card);
  });

  it('bez senzoru zálohy nevaruje, jen řekne, že údaje chybí', async () => {
    show('proxmox-backup-missing');
    expect((await screen.findByTestId('server-headline')).textContent).toBe(
      `1 upozornění · ha-vm má plnou paměť (93${NB}%)`,
    );
    const card = screen.getByTestId('server-proxmox-backup');
    expect(card.textContent).toContain('Údaje o zálohách nejsou k dispozici');
    expect(card.getAttribute('data-tone')).toBeNull();
    expect(screen.queryByTestId('server-backup-stale')).toBeNull();
  });

  it('propíše kritické úložiště do verdiktu i pruhu', async () => {
    show('proxmox-storage-critical');
    expect((await screen.findByTestId('server-headline')).textContent).toBe(
      `Úložiště local-lvm 96${NB}%`,
    );
    expect(screen.getByRole('meter', { name: 'local-lvm' }).getAttribute('data-tone')).toBe('crit');
    fireEvent.click(screen.getByTestId('server-hero-fix'));
    expect(document.activeElement).toBe(screen.getByTestId('server-proxmox-storages'));
  });
});

describe('Full scenarios (Proxmox + Glances + NAS)', () => {
  it('full-ok: 3 dlaždice zařízení, verdikt V pořádku, všechna zařízení v pořádku', async () => {
    show('full-ok');
    expect((await screen.findByTestId('server-headline')).textContent).toBe('V pořádku');
    expect(screen.getByTestId('server-device-tile-host')).toBeTruthy();
    expect(screen.getByTestId('server-device-tile-guests')).toBeTruthy();
    expect(screen.getByTestId('server-device-tile-nas-0')).toBeTruthy();
    const subline = screen.getByTestId('server-hero-devices');
    expect(subline.textContent).toContain('3');
    expect(subline.textContent).toContain('v pořádku');
  });

  it('full-nas-warn: hero ukazuje NAS jako hlavní problém, dlaždice NAS je warn', async () => {
    show('full-nas-warn');
    const headline = await screen.findByTestId('server-headline');
    // Headline contains 'DS' (DS‑TEST with non-breaking hyphen from heroModel)
    expect(headline.textContent).toContain('DS');
    expect(headline.textContent).toContain('TEST');
    // NAS device tile should have warn tone
    const nasTile = screen.getByTestId('server-device-tile-nas-0');
    expect(nasTile.getAttribute('data-tone')).toBe('warn');
  });

  it('full-guest-warn: hero ukazuje ha-vm, dlaždice hostů je warn', async () => {
    show('full-guest-warn');
    const headline = await screen.findByTestId('server-headline');
    expect(headline.textContent).toContain('ha-vm');
    const guestsTile = screen.getByTestId('server-device-tile-guests');
    expect(guestsTile.getAttribute('data-tone')).toBe('warn');
  });

  it('full-ok: host sekce, hosté sekce i NAS sekce existují', async () => {
    show('full-ok');
    await screen.findByTestId('server-headline');
    expect(screen.getByTestId('server-host-section')).toBeTruthy();
    expect(screen.getByTestId('server-guests-section')).toBeTruthy();
    expect(screen.getByTestId('server-nas-section')).toBeTruthy();
  });
});

describe('NAS Synology', () => {
  it('nas-ok: karta NAS se zobrazí se stavem V pořádku, název jen jednou', async () => {
    show('nas-ok');
    const card = await screen.findByTestId('server-nas-card');
    expect(card).toBeTruthy();
    // Header is in section header, not in NasCard
    expect(screen.getAllByTestId('server-nas-name')).toHaveLength(1);
    expect(screen.getByTestId('server-nas-name').textContent).toBe('DS-TEST');
    expect(screen.getByTestId('server-nas-model').textContent).toContain('Synology');
    expect(screen.getByTestId('server-nas-status').textContent).toContain('V pořádku');
    expect(screen.getByTestId('server-nas-dsm-link')).toBeTruthy();
    expect(screen.getAllByTestId('server-disk')).toHaveLength(2);
  });

  it('nas-warn: 88 % svazek a forecast v kartě + warn hero', async () => {
    show('nas-warn');
    await screen.findByTestId('server-nas-card');
    // headline is 'Svazek 1 na DS‑TEST je zaplněn na 88 %' (non-breaking hyphen in DS‑TEST)
    expect((await screen.findByTestId('server-headline')).textContent).toContain('88');
    // NAS device tile exists and shows warn state
    expect(screen.getByTestId('server-device-tile-nas-0').getAttribute('data-tone')).toBe('warn');
    expect(screen.getByTestId('server-nas-forecast').textContent).toContain('25');
  });

  it('nas-off: sekce NAS se nezobrazí', async () => {
    show('nas-off');
    await screen.findByTestId('server-hero');
    expect(screen.queryByTestId('server-nas-section')).toBeNull();
  });
});

// ─── New tests: by-device polish (Refs #208 checklist items 1,2,5c/5d,6,7) ──

describe('By-device polish – hero a dlaždice (položky 1–2)', () => {
  it('položka 1: hero nemá meta řádek s Proxmox/uptime, jen subline se zařízeními', async () => {
    show('proxmox-ok');
    await screen.findByTestId('server-headline');
    // No host-meta in hero
    expect(
      screen.getByTestId('server-hero').querySelector('[data-testid="server-host-meta"]'),
    ).toBeNull();
    // Device count subline present
    const subline = screen.getByTestId('server-hero-devices');
    expect(subline.textContent).toContain('zařízení');
  });

  it('položka 1: full-ok hero má 3 zařízení · všechna v pořádku', async () => {
    show('full-ok');
    await screen.findByTestId('server-headline');
    const subline = screen.getByTestId('server-hero-devices');
    expect(subline.textContent).toContain('3');
    expect(subline.textContent.toLowerCase()).toContain('v pořádku');
  });

  it('položka 2: NAS dlaždice má název položky a roli NAS · N disk(y/ů)', async () => {
    show('nas-ok');
    await screen.findByTestId('server-headline');
    const nasTile = screen.getByTestId('server-device-tile-nas-0');
    // Name = item name (DS-TEST)
    expect(nasTile.querySelector('.srv-dt-name')?.textContent).toBe('DS-TEST');
    // Role contains 'NAS' and disk count
    const role = nasTile.querySelector('.srv-dt-role')?.textContent ?? '';
    expect(role).toContain('NAS');
    expect(role).toMatch(/disk|disky|disků/);
  });

  it('položka 4: dlaždice mají chevron (tappable)', async () => {
    show('nas-ok');
    await screen.findByTestId('server-headline');
    // All device tiles have a chevron span
    const hostTile = screen.getByTestId('server-device-tile-host');
    expect(hostTile.querySelector('.srv-dt-chevron')).toBeTruthy();
    const nasTile = screen.getByTestId('server-device-tile-nas-0');
    expect(nasTile.querySelector('.srv-dt-chevron')).toBeTruthy();
  });
});

describe('By-device polish – pve sekce (položka 5)', () => {
  it('položka 5c: SERVER_ANCHORS.storage kotví na ul uvnitř Disky a úložiště karty', async () => {
    show('proxmox-ok');
    await screen.findByTestId('server-headline');
    // The storage anchor element (server-proxmox-storages) exists inside host section
    const storagesEl = screen.getByTestId('server-proxmox-storages');
    expect(storagesEl).toBeTruthy();
    const hostSection = screen.getByTestId('server-host-section');
    expect(hostSection.contains(storagesEl)).toBe(true);
    // Disks card heading says 'Disky a úložiště'
    const disksCard = screen.getByTestId('server-disks');
    expect(disksCard.querySelector('h3')?.textContent).toBe('Disky a úložiště');
    // Disk I/O one-liner is present
    expect(screen.getByTestId('server-host-diskio')).toBeTruthy();
  });

  it('položka 5d: SERVER_ANCHORS.consumers kotví uvnitř ProxmoxGuests karty', async () => {
    show('proxmox-ok');
    await screen.findByTestId('server-headline');
    const consumers = screen.getByTestId('server-host-consumers');
    expect(consumers).toBeTruthy();
    // Consumers block is inside the proxmox-guests card
    const guestsCard = screen.getByTestId('server-proxmox-guests');
    expect(guestsCard.contains(consumers)).toBe(true);
  });
});

describe('By-device polish – hosté sekce (položka 6)', () => {
  it('položka 6: ProxmoxGuests karta nemá nadpis "Virtuální stroje a kontejnery"', async () => {
    show('proxmox-ok');
    await screen.findByTestId('server-headline');
    const guestsCard = screen.getByTestId('server-proxmox-guests');
    // No h3 heading inside the card
    const h3 = guestsCard.querySelector('h3');
    expect(h3).toBeNull();
  });

  it('položka 6: počet běžících hostů je v meta sekce header (ne v kartě)', async () => {
    show('proxmox-ok');
    await screen.findByTestId('server-headline');
    const guestsSection = screen.getByTestId('server-guests-section');
    // The section header role text contains the count
    const roleEl = guestsSection.querySelector('.srv-sh-role');
    expect(roleEl?.textContent).toContain('spuštěno');
    expect(roleEl?.textContent).toMatch(/\d/);
  });
});

describe('By-device polish – NAS uptime (položka 7)', () => {
  it('položka 7: uptime je jen v záhlaví sekce, ne v dl fakt NAS karty', async () => {
    show('nas-ok');
    await screen.findByTestId('server-nas-card');
    // Section header has uptime
    expect(screen.getByTestId('server-nas-uptime-sh')).toBeTruthy();
    // NasCard facts dl does NOT have uptime dt/dd
    const nasCard = screen.getByTestId('server-nas-card');
    const facts = nasCard.querySelector('.srv-nas-facts');
    const dts = [...(facts?.querySelectorAll('dt') ?? [])].map((el) => el.textContent);
    expect(dts.some((t) => t?.toLowerCase().includes('běh'))).toBe(false);
  });
});
