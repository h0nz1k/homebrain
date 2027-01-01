import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { buildMockSnapshot, withMixerFault } from '../mock.js';
import { FullSchematic } from './FullSchematic.js';
import { fullState } from './fullState.js';
import { firstPreset } from './FullSchematicSheet.js';
import { focusFacts } from './Legend.js';

afterEach(cleanup);
const NOW = Date.parse('2026-01-12T10:00:00Z');

describe('FullSchematic (live data)', () => {
  it('draws chevrons only on flowing pipes and none on closed / idle legs', () => {
    render(<FullSchematic snap={buildMockSnapshot('heating', 0, NOW)} theme="dark" />);
    const routes = new Set(
      Array.from(document.querySelectorAll('[data-flow-route]'), (el) =>
        el.getAttribute('data-flow-route'),
      ),
    );
    expect(routes.size).toBeGreaterThan(0);
    for (const r of routes) {
      expect(document.querySelector(`path[data-route="${r}"]`)?.getAttribute('data-state')).toBe(
        'flow',
      );
    }
    expect(routes.has('valve_to_tuv')).toBe(false);
    expect(routes.has('chlad_to_hx')).toBe(false);
  });

  it('missing values show – with the no-data style, never a placeholder number', () => {
    render(<FullSchematic snap={buildMockSnapshot('heating', 0, NOW)} theme="dark" />);
    const coll = document.querySelector('[data-label="hp_coll_in"]')!;
    expect(coll.textContent).toContain('Z kolektoru');
    expect(coll.querySelector('[data-reading="none"]')?.textContent?.trim()).toBe('–');
    const out = document.querySelector('[data-label="hp_t_out"]')!;
    expect(out.querySelector('[data-reading=""]')?.textContent).toMatch(/46,0\s?°C/u);
  });

  it('default data: mixing valve neutral ("poloha –"), no fault ring, no fault text', () => {
    render(<FullSchematic snap={buildMockSnapshot('heating', 0, NOW)} theme="dark" />);
    const valve = document.querySelector('[data-glyph="valve_mix"]')!;
    expect(valve.getAttribute('data-path')).toBe('unknown');
    expect(valve.querySelector('[data-fault-glyph]')).toBeNull();
    expect(screen.getByTestId('heating-full-mix-pct').textContent).toBe('poloha –');
    expect(document.querySelector('svg')!.textContent).not.toMatch(/porucha|nouzov/iu);
  });

  it('fault fixture (explicit key): ring + badge on the valve body, no callout pill', () => {
    const base = buildMockSnapshot('house', 0, NOW);
    render(
      <FullSchematic
        snap={withMixerFault({ ...base, house: { ...base.house, mixing_valve_pct: 100 } }, NOW)}
        theme="light"
      />,
    );
    expect(screen.getByTestId('heating-full-mix-fault')).toBeTruthy();
    const valve = document.querySelector('[data-glyph="valve_mix"]')!;
    expect(valve.getAttribute('data-path')).toBe('A');
    expect(valve.querySelector('[data-fault-glyph]')).not.toBeNull();
    expect(valve.querySelector('[data-open-path]')).not.toBeNull();
    expect(document.querySelector('.fs-pill')).toBeNull();
    expect(
      document.querySelector('path[data-route="jbyp_to_mix"]')?.getAttribute('data-state'),
    ).toBe('closed');
    expect(document.querySelector('[data-junction="j_byp"]')).not.toBeNull();
    expect(document.querySelector('[data-bridge="jbyp_to_mix"]')).not.toBeNull();
  });

  it('rybárna shows its tempering state; fish water drawn as off (power mark), not empty', () => {
    render(<FullSchematic snap={buildMockSnapshot('idle', 0, NOW)} theme="dark" />);
    expect(screen.getByTestId('heating-full-fish-state').textContent).toBe('netopí – teplo stačí');
    expect(
      document.querySelector('[data-glyph="ryb_water"][data-state="off"] [data-off-mark]'),
    ).not.toBeNull();
    expect(screen.getByTestId('heating-full-cool-state').textContent).toBe('bez signálu');
  });

  it('pool card: return temperature, floor heating and filtration pumps', () => {
    render(<FullSchematic snap={buildMockSnapshot('heating', 0, NOW)} theme="dark" />);
    const card = screen.getByTestId('heating-full-pool-card');
    expect(card.textContent).toContain('Bazén');
    // the return value is named in full and tied to the return pipe by a sensor dot + leader
    const ret = card.querySelector('[data-pool-row="Zpátečka ohřevu bazénu"]')!;
    expect(ret.getAttribute('data-pipe')).toBe('bottom_to_tank');
    expect(ret.textContent).toBe('Zpátečka ohřevu bazénu27,9\u00a0°C');
    expect(ret.querySelector('[data-leader="pool_return"]')).not.toBeNull();
    expect(ret.querySelector('[data-sensor-for="pool_return"] .fs-sensor')).not.toBeNull();
    // the return is not the water temperature: the basin water has no sensor (neutral style)
    const water = card.querySelector('[data-pool-row="Voda v bazénu"] tspan')!;
    expect(water.textContent).toBe('neměřeno');
    expect(water.getAttribute('class')).toBe('fs-nodata-card');
    expect(card.textContent).toContain('Ohřev dnastojí');
    expect(card.textContent).toContain('Filtracestojí');
  });

  it('summary panel: same pool rows and labels as the card, unmeasured water muted', () => {
    const st = fullState(buildMockSnapshot('heating', 0, NOW));
    const facts = focusFacts('basin', st);
    expect(facts[0]).toEqual(['Zpátečka ohřevu bazénu', '27,9\u00a0°C']);
    expect(facts[1]).toEqual(['Voda v bazénu', 'neměřeno', true]);
    expect(focusFacts('hp', st).map(([k]) => k)).toContain('Výstup TČ');
    expect(focusFacts('hp', st).map(([k]) => k)).not.toContain('Výstup do topení');
  });

  it('tank says just AKN; zone titles are plates', () => {
    render(<FullSchematic snap={buildMockSnapshot('heating', 0, NOW)} theme="dark" />);
    expect(document.querySelector('[data-label="tank"]')?.textContent).toBe('AKN');
    expect(document.querySelector('svg')!.textContent).not.toContain('akumulační');
    expect(document.querySelectorAll('[data-zone-title]').length).toBe(7);
  });

  it('no PLC codes in the normal view; service view shows the addresses of the private map', () => {
    const snap = buildMockSnapshot('heating', 0, NOW);
    const { unmount } = render(<FullSchematic snap={snap} theme="dark" />);
    expect(document.querySelectorAll('[data-service-code]')).toHaveLength(0);
    expect(document.querySelector('svg')!.textContent).not.toMatch(/\b[XYR]\d{2,4}\b/u);
    unmount();
    render(<FullSchematic snap={snap} service theme="dark" />);
    const codes = Array.from(
      document.querySelectorAll('[data-service-code]'),
      (el) => el.textContent,
    );
    expect(codes).toContain('X336');
    expect(codes).toContain('X360');
  });

  it('heat pump: production proportions, LED + compressor state, readouts outside', () => {
    render(<FullSchematic snap={buildMockSnapshot('idle', 0, NOW)} theme="dark" />);
    const hp = screen.getByTestId('heating-full-hp');
    expect(hp.getAttribute('data-compressor')).toBe('off');
    const cab = hp.querySelector('.fs-hp-cabinet')!;
    const w = Number(cab.getAttribute('width'));
    const h = Number(cab.getAttribute('height'));
    expect(w / h).toBeCloseTo(66 / 88, 3);
    expect(Number(cab.getAttribute('rx')) / w).toBeCloseTo(9 / 66, 3);
    const cut = hp.querySelector('.fs-hp-cutaway')!;
    expect(Number(cut.getAttribute('height')) / h).toBeCloseTo(29 / 88, 3);
    expect(hp.querySelector('.fs-comp-off')).not.toBeNull();
    expect(screen.getByTestId('heating-full-hp-state').textContent).toBe('kompresor stojí');
  });

  it('keeps the on-site questions visible as one numbered marker system', () => {
    render(<FullSchematic snap={buildMockSnapshot('heating', 0, NOW)} theme="dark" />);
    const badges = Array.from(
      document.querySelectorAll('[data-badge-for] text'),
      (el) => el.textContent,
    );
    expect(badges.sort()).toEqual(['?1', '?2', '?3', '?4']);
    expect(document.querySelectorAll('[data-badge-for] rect')).toHaveLength(0);
  });

  it('"Čerpadlo topení" stojí: the heating loop and the fish branch draw no chevrons, no motion', () => {
    const snap = buildMockSnapshot('heating', 0, NOW);
    expect(snap.pumps.heating).toBe(false);
    render(<FullSchematic snap={snap} theme="dark" />);
    const routes = Array.from(document.querySelectorAll('[data-flow-route]'), (el) =>
      el.getAttribute('data-flow-route'),
    );
    const heatingLoop = /mix|tut|jsup|rad|jret|jmix|vcool|hx_to_jbyp|jbyp|ryb|^js|^jr|lower|upper/u;
    expect(routes.filter((r) => heatingLoop.test(r!))).toEqual([]);
    expect(
      document.querySelector('path[data-route="jret_to_pump"]')?.getAttribute('data-state'),
    ).toBe('still');
    // every animated pipe is a flowing one
    const anim = document.querySelectorAll('.fs-flow-anim').length;
    expect(anim).toBe(document.querySelectorAll('path[data-route][data-state="flow"]').length);
  });

  it('names every pipe stub at the tank that a preset cuts off', () => {
    render(<FullSchematic snap={buildMockSnapshot('heating', 0, NOW)} theme="dark" />);
    const text = (k: string) => document.querySelector(`[data-label="${k}"]`)?.textContent;
    expect(text('stub_tank_ut_out')).toBe('do topení');
    expect(text('stub_tank_ut_in')).toBe('z topení');
    expect(text('stub_tank_pool_out')).toBe('do bazénu');
    expect(text('stub_tank_pool_in')).toBe('z bazénu');
    expect(text('stub_tank_solar_in')).toBe('ze soláru');
    expect(text('stub_tank_solar_out')).toBe('do soláru');
    expect(text('stub_valve_dhw_a')).toBe('do horní části (TUV)');
  });

  it('outdoor tag: renders temperature value from snap.outdoor.temp', () => {
    render(<FullSchematic snap={buildMockSnapshot('heating', 0, NOW)} theme="dark" />);
    const tag = document.querySelector('[data-testid="heating-full-outdoor"]');
    expect(tag).toBeTruthy();
    expect(tag!.querySelector('.fs-sensor')).toBeTruthy();
    expect(tag!.textContent).toContain('T venku · sever');
    const reading = tag!.querySelector('[data-reading=""]');
    expect(reading).toBeTruthy();
    expect(reading!.textContent).toMatch(/\d/u);
    expect(reading!.textContent).toContain('°C');
  });

  it('outdoor tag: shows – with no-data class when outdoor.temp is null', () => {
    const snap = buildMockSnapshot('heating', 0, NOW);
    snap.outdoor.temp = null;
    render(<FullSchematic snap={snap} theme="dark" />);
    const tag = document.querySelector('[data-testid="heating-full-outdoor"]');
    expect(tag).toBeTruthy();
    const none = tag!.querySelector('[data-reading="none"]');
    expect(none).toBeTruthy();
    expect(none!.textContent?.trim()).toBe('\u2013');
    expect(none!.getAttribute('class')).toBe('fs-nodata');
  });
});

describe('solar view', () => {
  it('a phone opens on the solar circuit only while the sun alone charges the tank', () => {
    const solar = buildMockSnapshot('solar', 0, NOW);
    const heating = buildMockSnapshot('heating', 0, NOW);
    expect(firstPreset(390, solar)).toBe('collector');
    expect(firstPreset(390, heating)).toBe('hp');
    expect(firstPreset(1280, solar)).toBe('all');
    const both = { ...heating, extras: { ...heating.extras, solar: solar.extras.solar } };
    expect(firstPreset(390, both)).toBe('hp');
    const none = { ...solar, extras: { ...solar.extras, solar: null } };
    expect(firstPreset(390, none)).toBe('hp');
  });

  it('lists the collector temperature and the pump under the phone frame', () => {
    const facts = new Map(
      focusFacts('collector', fullState(buildMockSnapshot('solar', 0, NOW))).map(([k, v]) => [
        k,
        v,
      ]),
    );
    expect(facts.get('Čerpadlo solár')).toBe('běží');
    expect(facts.get('Kolektor')).toMatch(/54,8\s?°C/u);
  });
});
