// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { createMockWeatherAdapter, createWsAdapter, setWeatherAdapterFactory } from '../adapter.js';
import { buildMockSnapshot } from '../fixtures.js';
import WeatherView from './WeatherView.js';

afterEach(() => {
  cleanup();
  setWeatherAdapterFactory((c) => (c ? createWsAdapter(c) : null));
});

describe('WeatherView', () => {
  it('vykreslí souvislý výhled na 24 h a 10 dní před podrobnostmi', async () => {
    setWeatherAdapterFactory(() => createMockWeatherAdapter('default'));
    render(<WeatherView />);
    expect((await screen.findByTestId('weather-now-temp')).textContent).toContain('7,8°C');
    expect(screen.getByTestId('weather-alert-banner').textContent).toContain('Oranžová výstraha');
    const block = screen.getByRole('region', { name: 'Teď a dál' });
    expect(block.querySelectorAll(':scope > .wx-sky')).toHaveLength(1);
    expect(
      [...block.querySelectorAll(':scope > section')].map((node) =>
        node.getAttribute('data-testid'),
      ),
    ).toEqual(['weather-hero', 'weather-hourly', 'weather-10d']);
    expect(block.querySelector('.wx-card')).toBeNull();
    expect(block.querySelector('.wx-hour-column')!.getAttribute('data-sky')).toBe(
      screen.getByTestId('weather-hero').getAttribute('data-sky'),
    );
    // one warning, shown once – inside the hero
    expect(
      screen.getByTestId('weather-hero').contains(screen.getByTestId('weather-warnings')),
    ).toBe(true);
    expect(screen.getAllByText('Silný vítr')).toHaveLength(1);
    expect(screen.getByTestId('weather-hero-sentence').textContent).toMatch(/^Oblačno/);
    // models chart: 3 strongest models by default, the rest behind legend toggles
    const legend = screen.getByTestId('weather-models-legend');
    expect(legend.querySelectorAll('button[aria-pressed="true"]')).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Všechny modely' }));
    expect(legend.querySelectorAll('button[aria-pressed="false"]')).toHaveLength(0);
    expect(screen.getByTestId('weather-alert-banner').textContent).toContain('ORP Testov');
    expect(await screen.findByTestId('weather-radar-map')).toBeTruthy();
    expect(screen.getByTestId('weather-radar-headline').textContent).toBe('Déšť za ~35 min, slabý');
    expect(screen.getByTestId('weather-radar-time').textContent).toContain('teď');
    expect(screen.getByTestId('weather-radar-minutes').getAttribute('aria-label')).toContain(
      'do 35 min sucho',
    );
    fireEvent.click(screen.getByTestId('weather-radar-zoom-cesko'));
    expect(screen.getByTestId('weather-radar-map').getAttribute('data-scope')).toBe('cz');
    expect(screen.getByTestId('weather-warnings').textContent).toContain('Silný vítr');
    expect(screen.getByTestId('weather-10d').querySelectorAll('li')).toHaveLength(10);
    // hero "Dnes 2° až 8°" and the 10-day "Dnes" row show the same min/max
    const heroRange = /Dnes (-?\d+)° až (-?\d+)°/.exec(
      screen.getByTestId('weather-hero').textContent ?? '',
    );
    const todayRow = screen.getByTestId('weather-10d').querySelector('li')!;
    expect(heroRange).not.toBeNull();
    expect(todayRow.textContent).toContain('Dnes');
    expect(todayRow.querySelector('.wx-day-min')!.textContent).toBe(`${heroRange![1]}°`);
    expect(todayRow.querySelector('.wx-day-max')!.textContent).toBe(`${heroRange![2]}°`);
    expect(screen.getByTestId('weather-hourly').querySelectorAll('[aria-pressed]')).toHaveLength(
      24,
    );
    expect(screen.getByTestId('weather-sources').textContent).toContain(
      'Open-Meteo.com (CC BY 4.0)',
    );
    expect(screen.getByTestId('weather-score').textContent).toContain('Mix je o');
    fireEvent.click(screen.getByRole('tab', { name: 'Srážky' }));
    expect(screen.getByRole('tab', { name: 'Srážky' }).getAttribute('aria-selected')).toBe('true');
  });

  it('obloha sleduje zvolenou hodinu a den, naměřené hodnoty zůstávají (#228)', async () => {
    setWeatherAdapterFactory(() => createMockWeatherAdapter('default'));
    render(<WeatherView />);
    const temp = (await screen.findByTestId('weather-now-temp')).textContent;
    const forecast = screen.getByTestId('weather-forecast');
    const sentence = screen.getByTestId('weather-hero-sentence').textContent;
    const nowSky = forecast.getAttribute('data-sky');
    // The caption exists only while the sky previews another moment than now.
    const label = () => screen.queryByTestId('weather-sky-moment');
    expect(label()).toBeNull();
    expect(screen.queryByRole('button', { name: /zpět na teď/i })).toBeNull();
    expect(screen.getByTestId('weather-moon-phase').textContent).toMatch(/ \d+\u00a0%/);
    // 10:40 in Prague; column 10 is 20:00, after dark.
    fireEvent.click(screen.getByTestId('weather-hourly').querySelectorAll('.wx-hour-column')[10]!);
    expect(label()!.textContent).toBe('Náhled oblohy: dnes 20:00');
    expect(screen.getByTestId('weather-hero').contains(label())).toBe(true);
    expect(forecast.getAttribute('data-sky')).toMatch(/^night-/);
    expect(forecast.getAttribute('data-wx-moment')).toBe('picked');
    expect(screen.getByTestId('weather-now-temp').textContent).toBe(temp);
    expect(screen.getByTestId('weather-hero-sentence').textContent).toBe(sentence);
    fireEvent.click(screen.getByRole('button', { name: /zpět na teď/i }));
    expect(label()).toBeNull();
    expect(forecast.getAttribute('data-sky')).toBe(nowSky);
    // A later day without a picked hour shows its noon.
    fireEvent.click(screen.getByTestId('weather-10d').querySelectorAll('button')[1]!);
    expect(label()!.textContent).toBe('Náhled oblohy: zítra 12:00');
    fireEvent.click(screen.getByRole('button', { name: /zpět na teď/i }));
    expect(label()).toBeNull();
  });

  it('jedna obloha pro celou stránku, pás bez vlastní oblohy (#256)', async () => {
    setWeatherAdapterFactory(() => createMockWeatherAdapter('default'));
    render(<WeatherView />);
    const forecast = await screen.findByTestId('weather-forecast');
    const page = screen.getByTestId('weather-page-sky');
    const root = screen.getByTestId('weather');
    expect(page.parentElement).toBe(root);
    expect(page.getAttribute('data-sky')).toBe(forecast.getAttribute('data-sky'));
    expect(root.querySelector('.wx-hour-sky')).toBeNull();
    // Every detail card lies on the page sky, inside the wrapper that takes the sky's ink.
    const details = root.querySelector('.wx-details')!;
    expect(details.querySelectorAll('.wx-card').length).toBeGreaterThanOrEqual(5);
    expect(root.querySelectorAll('.wx-card').length).toBe(
      details.querySelectorAll('.wx-card').length,
    );
    expect(details.getAttribute('data-theme')).toBeNull();
    expect(screen.getByTestId('weather-10d').textContent).toContain(
      'Min–max · světlejší úsek = rozptyl modelů',
    );
    // A picked night hour recolours the whole page and turns the details dark.
    fireEvent.click(screen.getByTestId('weather-hourly').querySelectorAll('.wx-hour-column')[10]!);
    expect(forecast.getAttribute('data-sky')).toMatch(/^night-/);
    expect(page.getAttribute('data-sky')).toBe(forecast.getAttribute('data-sky'));
    expect(details.getAttribute('data-theme')).toBe('dark');
    fireEvent.click(screen.getByRole('button', { name: /zpět na teď/i }));
    expect(details.getAttribute('data-theme')).toBeNull();
  });

  it('„Dnes“ v 10 dnech je pohled příštích 24 h, jiný den jeho 0–23 h (#256)', async () => {
    // 21:45 in Prague: the rest of the day would be two columns.
    const data = buildMockSnapshot('calm', '2026-12-20T20:45:00Z');
    setWeatherAdapterFactory(() => ({
      ...createMockWeatherAdapter('calm'),
      fetch: async () => data,
    }));
    render(<WeatherView />);
    const hourly = await screen.findByTestId('weather-hourly');
    const days = () => [...screen.getByTestId('weather-10d').querySelectorAll('button')];
    const columns = () => [...hourly.querySelectorAll('.wx-hour-column')];
    const hourlyNow = () => screen.getByTestId('weather-hourly');
    expect(days()[0]!.textContent).toBe('Dnes');
    expect(days()[0]!.getAttribute('aria-pressed')).toBe('true');
    expect(columns()).toHaveLength(24);
    fireEvent.click(days()[0]!);
    expect(hourlyNow().querySelector('.wx-ct')!.textContent).toBe('Po hodinách · příštích 24 h');
    expect(hourlyNow().querySelectorAll('.wx-hour-column')).toHaveLength(24);
    expect(hourlyNow().querySelector('.wx-hour-time')!.textContent).toBe('Teď');
    expect(screen.queryByTestId('weather-sky-moment')).toBeNull();
    expect(days()[0]!.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(days()[1]!);
    expect(hourlyNow().querySelector('.wx-ct')!.textContent).toBe('Po hodinách · pondělí 21. 12.');
    const times = [...hourlyNow().querySelectorAll('.wx-hour-time')].map((n) => n.textContent);
    expect(times).toEqual(Array.from({ length: 24 }, (_, hour) => String(hour)));
    expect(days().map((day) => day.getAttribute('aria-pressed'))).toEqual(
      days().map((_, i) => String(i === 1)),
    );
    // "Dnes" returns to the default strip.
    fireEvent.click(days()[0]!);
    expect(hourlyNow().querySelector('.wx-ct')!.textContent).toBe('Po hodinách · příštích 24 h');
    expect(days()[0]!.getAttribute('aria-pressed')).toBe('true');
  });

  it('hero a řádek „Teď“ mají jednu pocitovou teplotu a souhrn neprotiřečí nowcastu (#256)', async () => {
    const data = buildMockSnapshot('calm', '2026-12-20T20:45:00Z');
    // The station has no wind sensor; its own apparent temperature equals the temperature.
    Object.assign(data.current, { t2m: 9.4, feels_like: 9.4, wind: 6 });
    Object.assign(data.current.provenance, { feels_like: 'station', wind: 'blend' });
    Object.assign(data.hourly[0]!, { t2m: 9.2, wind: 6, feels_like: 5 });
    data.hourly.forEach((hour) => Object.assign(hour, { precip: 0, pop: 0.02 }));
    Object.assign(data.nowcast, { status: 'soon', eta_min: 0, intensity: 'light' });
    setWeatherAdapterFactory(() => ({
      ...createMockWeatherAdapter('calm'),
      fetch: async () => data,
    }));
    render(<WeatherView />);
    expect((await screen.findByTestId('weather-feels-like')).textContent).toBe('6,5°');
    const detail = screen.getByTestId('weather-hour-detail').textContent!.replace(/\u00a0/g, ' ');
    expect(detail).toContain('9 °C(pocitově 6 °C)');
    expect(screen.getByTestId('weather-hero-sentence').textContent).toContain(
      'Slabý déšť právě začíná',
    );
    expect(screen.getByTestId('weather-hour-summary').textContent).toBe(
      'Teď slabý déšť, pak bez srážek',
    );
    // A later day is the models' own; the nowcast says nothing about it.
    fireEvent.click(screen.getByTestId('weather-10d').querySelectorAll('button')[1]!);
    expect(screen.getByTestId('weather-hour-summary').textContent).toBe('Bez srážek');
  });

  it('shows observed winter fog in the header and current tile even if the forecast differs', async () => {
    const data = buildMockSnapshot('calm', '2026-12-17T13:00:00Z');
    Object.assign(data.current, { condition: 'fog', rh: 100, t2m: 1.3 });
    Object.assign(data.hourly[0]!, { condition: 'rain', cloud: 40, wmo: 80 });
    Object.assign(data.hourly[1]!, { condition: 'fog', cloud: 100 });
    setWeatherAdapterFactory(() => ({
      ...createMockWeatherAdapter('calm'),
      fetch: async () => data,
    }));
    render(<WeatherView />);
    const block = await screen.findByTestId('weather-forecast');
    const hero = screen.getByTestId('weather-hero');
    expect(block.getAttribute('data-sky')).toBe('low-fog');
    expect(hero.getAttribute('data-sky')).toBe('low-fog');
    expect(screen.getByTestId('weather-hero-sentence').textContent).toMatch(/^Mlha/);
    const hours = block.querySelectorAll('.wx-hour-column');
    for (const tile of [hours[0]!, hours[1]!]) {
      expect(tile.getAttribute('data-sky')).toBe('low-fog');
      expect(tile.getAttribute('aria-label')).toContain('Mlha');
      expect(tile.querySelector('.wx-hi-fog')).not.toBeNull();
      expect(tile.querySelector('.wx-hi-sun')).toBeNull();
    }
  });

  it('bez připojení nezobrazí fixture, ale stav nedostupnosti', async () => {
    render(<WeatherView />);
    const alert = await screen.findByTestId('weather-error');
    expect(alert.getAttribute('role')).toBe('alert');
    expect(alert.textContent).toContain('Počasí není k dispozici');
    expect(alert.textContent).toContain('není připojena');
    // Without an adapter there is nothing to retry.
    expect(screen.queryByRole('button', { name: 'Zkusit znovu' })).toBeNull();
  });

  it('chyba načtení: ErrorState se „Zkusit znovu“, další pokus načte data', async () => {
    const ok = createMockWeatherAdapter('default');
    let calls = 0;
    setWeatherAdapterFactory(() => ({
      ...ok,
      pollMs: 0,
      fetch: () => (++calls === 1 ? Promise.reject(new Error('timeout')) : ok.fetch()),
    }));
    render(<WeatherView />);
    expect((await screen.findByTestId('weather-error')).textContent).toContain('timeout');
    fireEvent.click(screen.getByRole('button', { name: 'Zkusit znovu' }));
    expect(await screen.findByTestId('weather-now-temp')).toBeTruthy();
    expect(calls).toBe(2);
  });

  it('nedostupná data: pomlčky, ne vymyšlená čísla', async () => {
    setWeatherAdapterFactory(() => createMockWeatherAdapter('unavailable'));
    render(<WeatherView />);
    expect((await screen.findByTestId('weather-now-temp')).textContent).toContain('—');
    expect(screen.getByTestId('weather-hourly').textContent).toContain('není k dispozici');
    expect(screen.getByTestId('weather-10d').textContent).toContain('není k dispozici');
  });

  it('WS adaptér volá homebrain/weather/get a validuje odpověď', async () => {
    const snap = buildMockSnapshot('calm');
    const adapter = createWsAdapter({
      sendMessagePromise: <T,>(msg: { type: string }) => {
        expect(msg.type).toBe('homebrain/weather/get');
        return Promise.resolve(snap as T);
      },
    } as never);
    await expect(adapter.fetch()).resolves.toBe(snap);
    const bad = createWsAdapter({ sendMessagePromise: () => Promise.resolve({}) } as never);
    await expect(bad.fetch()).rejects.toThrow('Neplatná');
  });

  it('U domu cell: shown with delta text when t_house present in fixture', async () => {
    setWeatherAdapterFactory(() => createMockWeatherAdapter('default'));
    render(<WeatherView />);
    const cell = await screen.findByTestId('weather-house-temp');
    expect(cell).toBeTruthy();
    // exact house value: fixture t_house = 7,1 °C (Cell renders value + <small> unit</small>)
    const val = cell.querySelector('.wx-val');
    expect(val?.textContent).toBe('7,1 °C');
    // exact delta: station t2m 7,8 − t_house 7,1 = −0,7 (U+2212, U+00A0 around °C)
    const sub = cell.querySelector('.wx-sub');
    expect(sub?.textContent).toBe('\u22120,7\u00a0°C oproti\u00a0stanici');
  });

  it('U domu cell: žádné delta, pokud station.values.t2m chybí (current.t2m je z modelu)', async () => {
    setWeatherAdapterFactory(() => {
      const base = createMockWeatherAdapter('default');
      return {
        ...base,
        fetch: async () => {
          const snap = await base.fetch();
          // Remove t2m from station values – backend would then fall back to blend for current.t2m
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          const { t2m: _unused, ...restValues } = snap.station.values;
          return {
            ...snap,
            station: { ...snap.station, values: restValues },
            // current.t2m comes from the model blend, not the station
            current: {
              ...snap.current,
              t2m: 7.8,
              provenance: { ...snap.current.provenance, t2m: 'blend' as const },
            },
          };
        },
      };
    });
    render(<WeatherView />);
    await screen.findByTestId('weather-now-temp');
    const cell = screen.getByTestId('weather-house-temp');
    // delta sub must be absent when station t2m is not directly measured
    expect(cell.querySelector('.wx-sub')).toBeNull();
  });

  it('U domu cell: žádné delta, pokud je stanice zastaralá', async () => {
    setWeatherAdapterFactory(() => {
      const base = createMockWeatherAdapter('default');
      return {
        ...base,
        fetch: async () => {
          const snap = await base.fetch();
          return { ...snap, station: { ...snap.station, status: 'stale' as const } };
        },
      };
    });
    render(<WeatherView />);
    await screen.findByTestId('weather-now-temp');
    const cell = screen.getByTestId('weather-house-temp');
    // delta sub must be absent when station is stale
    expect(cell.querySelector('.wx-sub')).toBeNull();
  });

  it('U domu cell: hidden when t_house is null', async () => {
    setWeatherAdapterFactory(() => {
      const base = createMockWeatherAdapter('default');
      return {
        ...base,
        fetch: async () => {
          const snap = await base.fetch();
          // Remove t_house from station values to simulate unbound key
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          const { t_house: _unused, ...rest } = snap.station.values;
          return { ...snap, station: { ...snap.station, values: rest } };
        },
      };
    });
    render(<WeatherView />);
    await screen.findByTestId('weather-now-temp'); // wait for data
    expect(screen.queryByTestId('weather-house-temp')).toBeNull();
  });
});
