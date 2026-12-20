import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, render, screen, waitFor } from '@testing-library/react';
import { expect, it, onTestFinished, vi } from 'vitest';
import { createEntityStore } from '@homebrain/ha-client';
import { createMockConnection } from '@homebrain/testing';
import { App, isKioskPanel, isKioskRoute } from './shell/App';
import { panelFontFaceCss } from './shell/injectFonts';

it('renders the configured module and its link to the changelog', async () => {
  render(<App store={createEntityStore()} moduleId="waste" />);
  expect(screen.getByRole('link', { name: 'Co je nového' }).getAttribute('href')).toBe(
    '/homebrain-dnes/changelog',
  );
  expect(await screen.findByText('Každá nádoba má svůj den', {}, { timeout: 10000 })).toBeDefined();
});

it('shows the HA menu button in narrow mode', () => {
  render(<App store={createEntityStore()} narrow />);
  expect(screen.getByRole('button', { name: 'Otevřít nabídku' })).toBeDefined();
  expect(screen.getByRole('navigation', { name: 'Informace o HomeBrainu' })).toBeTruthy();
});

it('loads Inter via resolved font asset URLs in the shell', () => {
  const css = panelFontFaceCss();
  expect(css).toContain('font-weight:200');
  expect(css).toContain('font-weight:400');
  expect(css).not.toContain("url('./");
  expect(css).toMatch(/url\('[^']+'\)/);
  const style = document.getElementById('homebrain-panel-fonts');
  expect(style?.textContent ?? '').not.toContain("url('./");
});

it('bundles both Inter subsets with the @fontsource unicode ranges for every weight', () => {
  const css = panelFontFaceCss();
  expect(css.match(/@font-face/g)).toHaveLength(10);
  for (const weight of [200, 400, 500, 600, 700]) {
    const source = readFileSync(
      join(import.meta.dirname, `../node_modules/@fontsource/inter/${weight}.css`),
      'utf8',
    );
    for (const subset of ['latin', 'latin-ext']) {
      expect(css).toContain(`inter-${subset}-${weight}-normal.woff2`);
      const block = source.split(`/* inter-${subset}-${weight}-normal */`)[1]!.split('}')[0]!;
      expect(css.replace(/\s/g, '')).toContain(
        block.match(/unicode-range: [^;]+;/)![0].replace(/\s/g, ''),
      );
    }
  }
});

it('exposes the top bar portal slot', () => {
  render(<App store={createEntityStore()} route={{ path: '/today' }} />);
  expect(document.getElementById('hb-topbar-slot')).not.toBeNull();
});

it('hides chrome in kiosk mode', () => {
  render(<App store={createEntityStore()} route={{ path: '/today/kiosk' }} />);
  expect(screen.queryByRole('navigation')).toBeNull();
  expect(document.querySelector('.hb-shell')?.getAttribute('data-kiosk')).toBe('true');
  expect(document.getElementById('hb-topbar-slot')).toBeNull();
});

it('detects kiosk via query string', () => {
  expect(isKioskRoute('/today', '?kiosk=1')).toBe(true);
  expect(isKioskRoute('/today', '')).toBe(false);
});

it('reacts to disconnection and ready events', async () => {
  const connection = createMockConnection();
  const { unmount } = render(<App store={createEntityStore()} connection={connection} />);
  await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
  act(() => connection.emit('disconnected'));
  expect(
    screen.getByText('Odpojeno od Home Assistantu – zobrazená data mohou být zastaralá'),
  ).toBeDefined();
  act(() => connection.emit('ready'));
  expect(screen.queryByRole('status')).toBeNull();
  unmount();
});

it('falls back to today for unknown routes', () => {
  render(<App store={createEntityStore()} moduleId="unknown" />);
  expect(document.querySelector('.hb-topbar-title')?.textContent).toBe('Dnes');
});

it('passes the waste module bindings to its view (Refs #5)', async () => {
  // Dopoledne v den svozu: po 14:00 se dnešní svoz bere jako vyvezený a hero přejde jinam,
  // takže test nesmí záviset na hodině běhu.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2030-07-18T08:00:00+02:00'));
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const store = createEntityStore();
  store.update({
    'sensor.demo_waste_next': {
      entity_id: 'sensor.demo_waste_next',
      state: new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(new Date()),
      last_updated: new Date().toISOString(),
      attributes: { waste_type: 'Papír' },
    },
  });
  render(
    <App
      store={store}
      connection={createMockConnection({
        'homebrain/bindings/get': { waste: { waste_next: 'sensor.demo_waste_next' } },
      })}
      moduleId="waste"
    />,
  );
  expect(await screen.findByRole('heading', { name: 'Papír' }, { timeout: 10000 })).toBeDefined();
  expect(screen.getByLabelText('dnes', { selector: '.wb-countdown' })).toBeDefined();
  expect(screen.queryByTestId('waste-today')).toBeNull();
  expect(screen.queryByText('Není nastavena vazba na entitu odpadů')).toBeNull();
});

it('kiosk role (server session) forces the kiosk shell on Dnes and sends no admin-only commands', async () => {
  const connection = createMockConnection({
    'homebrain/bindings/get': {},
    'homebrain/session/get': {
      role: 'kiosk',
      visible_modules: ['energy', 'family', 'today', 'waste', 'weather'],
      is_admin: false,
      kiosk: true,
    },
  });
  const sent: string[] = [];
  const original = connection.sendMessagePromise.bind(connection);
  connection.sendMessagePromise = <T,>(message: { type: string }) => {
    sent.push(message.type);
    return original<T>(message);
  };
  const { container } = render(
    <App store={createEntityStore()} connection={connection} moduleId="wine" />,
  );
  await waitFor(() =>
    expect(container.querySelector('.hb-shell')?.getAttribute('data-kiosk')).toBe('true'),
  );
  expect(screen.queryByRole('navigation')).toBeNull();
  expect(sent).toContain('homebrain/session/get');
  const adminOnly = sent.filter(
    (type) => type === 'homebrain/bindings/set' || type.startsWith('homebrain/wine'),
  );
  expect(adminOnly).toEqual([]);
}, 15000);

it('shows "Modul nedostupný" when the module backend failed to start (#28)', async () => {
  const connection = createMockConnection({
    'homebrain/bindings/get': {},
    'homebrain/session/get': {
      role: 'owner',
      visible_modules: ['wine', 'waste'],
      is_admin: true,
      kiosk: false,
      unavailable_modules: ['wine'],
    },
  });
  render(<App store={createEntityStore()} connection={connection} moduleId="wine" />);
  expect((await screen.findByRole('alert')).textContent).toContain('Modul nedostupný');
});

it('kiosk panel (config.kiosk) always renders Dnes in kiosk layout, ignoring the route', () => {
  expect(isKioskPanel({ config: { kiosk: true } })).toBe(true);
  expect(isKioskPanel({ config: {} })).toBe(false);
  expect(isKioskPanel(undefined)).toBe(false);
  const { container } = render(<App store={createEntityStore()} moduleId="wine" kioskPanel />);
  expect(container.querySelector('.hb-shell')?.getAttribute('data-kiosk')).toBe('true');
  expect(screen.queryByRole('navigation')).toBeNull();
});

it('production modules wire the live Dnes adapter (not the stub or fixtures)', async () => {
  const { getTodayAdapterFactory } = await import('@homebrain/module-today');
  const { buildMockSnapshot } = await import('@homebrain/module-weather');
  const store = createEntityStore();
  const connection = createMockConnection({
    'homebrain/bindings/get': {},
    'homebrain/session/get': { role: 'owner', visible_modules: ['today'], is_admin: true },
    'homebrain/weather/get': buildMockSnapshot('default'),
  });
  const adapter = getTodayAdapterFactory()({ store, bindings: {}, connection });
  const seen: number[] = [];
  const stop = adapter.subscribe((data) => seen.push(data.station.tempC));
  expect(adapter.get().ha.connected).toBe(true);
  await waitFor(() => expect(Number.isFinite(seen.at(-1))).toBe(true));
  expect(seen.at(-1)).toBe(buildMockSnapshot('default').station.values.t2m!.v);
  stop();
});

it('renders Dnes with live HA data: temperature shown, never „odpojeno“ while connected', async () => {
  const original = window.matchMedia;
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  try {
    const { buildMockSnapshot } = await import('@homebrain/module-weather');
    const store = createEntityStore();
    store.update({
      'sun.sun': {
        entity_id: 'sun.sun',
        state: 'above_horizon',
        last_updated: new Date().toISOString(),
        attributes: {
          next_rising: new Date(Date.now() + 20 * 3_600_000).toISOString(),
          next_setting: new Date(Date.now() + 3_600_000).toISOString(),
        },
      },
    });
    const connection = createMockConnection({
      'homebrain/bindings/get': {},
      'homebrain/session/get': { role: 'owner', visible_modules: ['today'], is_admin: true },
      'homebrain/weather/get': buildMockSnapshot('default'),
    });
    render(<App store={store} connection={connection} route={{ path: '/today' }} />);
    const temp = await screen.findByTestId('today-temp', {}, { timeout: 10000 });
    await waitFor(() => expect(temp.textContent).toMatch(/\d/));
    expect(document.body.textContent).not.toContain('odpojeno');
    expect(screen.getByTestId('ha-freshness').textContent).toMatch(/HA · (před|připojeno)/);
  } finally {
    window.matchMedia = original;
  }
}, 15000);

it('renders family inside the hidden settings panel', async () => {
  render(<App store={createEntityStore()} moduleId="settings" route={{ path: '/family' }} />);
  expect(document.querySelector('.hb-topbar-title')?.textContent).toBe('Nastavení');
  expect(await screen.findByRole('heading', { name: 'Rodina' }, { timeout: 10000 })).toBeDefined();
  expect(screen.queryByRole('navigation', { name: 'Hlavní navigace' })).toBeNull();
});

it('kiosk panel opened by an admin shows the ADR-0002 warning; a non-admin kiosk user does not', async () => {
  const session = (isAdmin: boolean) =>
    createMockConnection({
      'homebrain/bindings/get': {},
      'homebrain/session/get': {
        role: isAdmin ? 'owner' : 'kiosk',
        visible_modules: ['today'],
        is_admin: isAdmin,
        kiosk: !isAdmin,
      },
    });
  const admin = render(<App store={createEntityStore()} connection={session(true)} kioskPanel />);
  const warning = await screen.findByTestId('kiosk-admin-warning');
  expect(warning.textContent).toContain('administrátor');
  expect(warning.getAttribute('role')).toBe('alert');
  admin.unmount();
  const kiosk = render(<App store={createEntityStore()} connection={session(false)} kioskPanel />);
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.queryByTestId('kiosk-admin-warning')).toBeNull();
  kiosk.unmount();
  // Admin on the normal (non-kiosk) panel: no warning.
  const normal = render(
    <App store={createEntityStore()} connection={session(true)} moduleId="family" />,
  );
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.queryByTestId('kiosk-admin-warning')).toBeNull();
  normal.unmount();
}, 15000);

function sessionConnection(session: Record<string, unknown>) {
  const connection = createMockConnection({
    'homebrain/bindings/get': {},
    'homebrain/session/get': { kiosk: false, unavailable_modules: [], ...session },
  });
  const sent: string[] = [];
  const original = connection.sendMessagePromise.bind(connection);
  connection.sendMessagePromise = <T,>(message: { type: string }) => {
    sent.push(message.type);
    return original<T>(message);
  };
  return { connection, sent };
}

it('unmapped non-admin (guest) gets a calm „Nemáte přístup“ and the module never loads data', async () => {
  const { connection, sent } = sessionConnection({
    role: 'guest',
    visible_modules: ['about'],
    is_admin: false,
  });
  render(<App store={createEntityStore()} connection={connection} moduleId="waste" />);
  const state = await screen.findByTestId('hb-no-access');
  expect(state.textContent).toContain('Nemáte přístup');
  expect(state.getAttribute('role')).toBe('status');
  expect(screen.queryByText('Každá nádoba má svůj den')).toBeNull();
  expect(sent).not.toContain('homebrain/waste/history');
});

it('adult sees the opened family modules (Odpady, Energie) without the no-access state', async () => {
  const { connection } = sessionConnection({
    role: 'adult',
    visible_modules: ['energy', 'family', 'today', 'waste', 'weather'],
    is_admin: false,
  });
  render(<App store={createEntityStore()} connection={connection} moduleId="waste" />);
  expect(await screen.findByText('Každá nádoba má svůj den', {}, { timeout: 10000 })).toBeDefined();
  expect(screen.queryByTestId('hb-no-access')).toBeNull();
});

it('child opening Energie (not in its visible modules) gets „Nemáte přístup“', async () => {
  const { connection } = sessionConnection({
    role: 'child',
    visible_modules: ['family', 'today', 'waste', 'weather'],
    is_admin: false,
  });
  render(<App store={createEntityStore()} connection={connection} moduleId="energy" />);
  expect((await screen.findByTestId('hb-no-access')).textContent).toContain('Nemáte přístup');
});

it('an HA admin is never shown the no-access state', async () => {
  const { connection } = sessionConnection({
    role: 'owner',
    visible_modules: ['today'],
    is_admin: true,
  });
  render(<App store={createEntityStore()} connection={connection} moduleId="waste" />);
  expect(await screen.findByText('Každá nádoba má svůj den', {}, { timeout: 10000 })).toBeDefined();
  expect(screen.queryByTestId('hb-no-access')).toBeNull();
});

const DEDA = {
  role: 'custom',
  visible_modules: ['energy', 'heating', 'robots', 'waste', 'weather'],
  modules: { energy: 'full', heating: 'full', robots: 'full', waste: 'full', weather: 'full' },
  robot_slots: [1],
  is_admin: false,
};

it('„Vlastní“ user (Děda): HomeBrain navigation lists only the allowed modules', async () => {
  const { connection, sent } = sessionConnection(DEDA);
  render(<App store={createEntityStore()} connection={connection} moduleId="waste" />);
  const nav = await screen.findByTestId('hb-module-nav');
  expect(nav.getAttribute('aria-label')).toBe('Hlavní navigace');
  expect(
    [...nav.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href')]),
  ).toEqual([
    ['Počasí', '/homebrain-pocasi'],
    ['Energie', '/homebrain-energie'],
    ['Topení', '/homebrain-topeni'],
    ['Odpady', '/homebrain-odpady'],
    ['Roboti', '/homebrain-roboti'],
  ]);
  expect(screen.getByTestId('hb-module-nav-waste').getAttribute('aria-current')).toBe('page');
  expect(screen.queryByTestId('hb-no-access')).toBeNull();
  // No sidebar lock in the session: Home Assistant's user data is never touched.
  expect(sent.filter((type) => type.startsWith('frontend/') || type === 'get_panels')).toEqual([]);
});

it('Děda outside his modules gets „Nemáte přístup“ and still the navigation', async () => {
  const { connection, sent } = sessionConnection(DEDA);
  render(<App store={createEntityStore()} connection={connection} moduleId="family" />);
  expect((await screen.findByTestId('hb-no-access')).textContent).toContain('Nemáte přístup');
  expect(screen.getByTestId('hb-module-nav').querySelectorAll('a')).toHaveLength(5);
  expect(screen.queryByTestId('hb-module-nav-family')).toBeNull();
  expect(sent).not.toContain('homebrain/family/get');
});

it('role-based users and admins keep the Home Assistant sidebar as their only navigation', async () => {
  for (const session of [
    { role: 'adult', visible_modules: ['waste', 'weather'], is_admin: false },
    { role: 'owner', visible_modules: ['waste'], is_admin: true },
  ]) {
    const { connection } = sessionConnection(session);
    const view = render(
      <App store={createEntityStore()} connection={connection} moduleId="waste" />,
    );
    expect(
      await screen.findByText('Každá nádoba má svůj den', {}, { timeout: 10000 }),
    ).toBeDefined();
    expect(screen.queryByTestId('hb-module-nav')).toBeNull();
    view.unmount();
  }
});
