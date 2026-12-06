import { describe, expect, it } from 'vitest';
import {
  countLabel,
  deviceWorstSeverity,
  effectiveSeverity,
  firmwareDevices,
  floorLabel,
  floorRows,
  fmtGb,
  fmtMbps,
  fmtMiB,
  gatewayLoadLevel,
  gatewayUptimeLabel,
  glue,
  heroModel,
  loadRows,
  localTimeHM,
  outagesDurationLabel,
  pastOutages24h,
  problemDevice,
  radioText,
  seriesMaxGw,
  signalBars,
  sinceIso,
  smoothSeriesGw,
  sourceModel,
  speedLabel,
  splitProblems,
  statTiles,
  unifiAccountLabel,
} from './format.js';
import { createMockNetworkApi } from './mock.js';
import { networkSignals } from './signal.js';

const NOW = 1_800_000_000;
const snap = (scenario: 'problems' | 'ok' | 'down' | 'empty') =>
  createMockNetworkApi({ scenario, now: () => NOW }).get();

describe('Síť format', () => {
  it('hero headline = top problem, badge counts problems and tips', async () => {
    const s = await snap('problems');
    expect(heroModel(s)).toMatchObject({
      severity: 'warning',
      headline: 'Terasa vypadává',
      badge: '3 problémy · 2 tipy',
    });
    expect(heroModel(s).context).toContain('Internet je v pořádku.');
    // The detail sentence stays in the problem card only.
    expect(heroModel(s).context).not.toContain('odpojeno');
    expect(heroModel(s).topId).toBe('ap-terasa');
  });

  it('calm hero when nothing is wrong, critical when internet is down', async () => {
    expect(heroModel(await snap('ok'))).toMatchObject({
      severity: 'ok',
      headline: 'Síť v pořádku',
      badge: 'Vše v pořádku',
    });
    const down = heroModel(await snap('down'));
    expect(down).toMatchObject({ severity: 'critical', headline: 'Internet nefunguje' });
    expect(down.context).not.toContain('Internet je v pořádku');
  });

  it('past outages in 24 h are named instead of a plain „v pořádku“', async () => {
    const gw = (gateway: 'gw-ok' | 'gw-warn' | 'gw-internet-down') =>
      createMockNetworkApi({ scenario: 'ok', gateway, now: () => NOW }).get();
    const plain = (text: string | undefined) => text?.replaceAll('\u00a0', ' ');
    const warn = await gw('gw-warn');
    const past = pastOutages24h(warn);
    expect(plain(past?.hero)).toBe('Internet teď funguje, za 24 h 2× vypadl (nejdelší 15 min).');
    expect(plain(past?.strip)).toBe('Internet teď funguje (2 výpadky za 24 h).');
    expect(heroModel(warn).context).toBe(past?.hero);
    const calm = heroModel({ ...warn, problems: [] });
    expect(plain(calm.context)).toMatch(/^Internet teď funguje, za 24 h 2× vypadl .+ online\.$/);
    // Zero outages keep the old wording; an ongoing outage is not a „past“ one.
    expect(pastOutages24h(await gw('gw-ok'))).toBeNull();
    expect(heroModel(await gw('gw-ok')).context).toMatch(/^Internet běží/);
    expect(pastOutages24h(await gw('gw-internet-down'))).toBeNull();
    // Older backends without longest_s_24h: no „nejdelší“ part.
    const legacy = {
      ...warn,
      gateway: {
        ...warn.gateway!,
        outages: { ...warn.gateway!.outages!, longest_s_24h: undefined },
      },
    };
    expect(plain(pastOutages24h(legacy)?.hero)).toBe('Internet teď funguje, za 24 h 2× vypadl.');
  });

  it('stat tiles: internet latency, APs online, devices split', async () => {
    const tiles = statTiles(await snap('problems'));
    expect(tiles.map((t) => [t.id, t.value])).toEqual([
      ['internet', '14 ms'],
      ['aps', '7 / 7'],
      ['switches', '3 / 3'],
      ['clients', '31'],
    ]);
    // All 7 APs are online: the count stays calm, only the attention count is amber.
    expect(tiles[1]).toMatchObject({
      tone: 'ok',
      detail: '1 k řešení',
      detailTone: 'warn',
    });
  });

  it('floors top-down with outdoor last and switches on their floor', async () => {
    const rows = floorRows(await snap('problems'));
    expect(rows.map((r) => r.name)).toEqual([
      '2. patro',
      '1. patro',
      'Přízemí',
      '\u22121. patro',
      'Venku',
    ]);
    expect(rows.find((r) => r.id === 'outdoor')!.aps[0]).toMatchObject({
      name: 'Terasa',
      problem: 'warning',
    });
    expect(rows.find((r) => r.id === 'fm1')!.switches).toBe(3);
  });

  it('load rows sorted by clients with a share sentence', async () => {
    const { rows, note } = loadRows(await snap('problems'));
    expect(rows[0]).toMatchObject({ name: 'Pracovna', clients: 8, frac: 1 });
    expect(note).toBe('Rozložení je v normě – nejvíc má Pracovna (26 %).');
  });

  it('glue keeps numbers with units and one-letter prepositions on one line', () => {
    expect(glue('nejvíc má Pracovna (26 %).')).toBe('nejvíc má Pracovna (26\u00a0%).');
    expect(glue('zapojte do USW Ultra (zbývá 30 W).')).toBe(
      'zapojte do USW Ultra (zbývá 30\u00a0W).',
    );
    expect(glue('Připojený k Pracovna (-1. patro) v Přízemí, 41 min.')).toBe(
      'Připojený k\u00a0Pracovna (\u22121. patro) v\u00a0Přízemí, 41\u00a0min.',
    );
    expect(glue('3 switche, 2 hodiny')).toBe('3 switche, 2 hodiny');
    expect(floorLabel('-1. patro')).toBe('\u22121. patro');
  });

  it('problems ordered by severity, tips after them', () => {
    const mk = (id: string, severity: 'critical' | 'warning' | 'notice' | 'info') =>
      ({ id, severity }) as never;
    const { serious, tips } = splitProblems([
      mk('a', 'warning'),
      mk('b', 'info'),
      mk('c', 'critical'),
      mk('d', 'notice'),
    ]);
    expect(serious.map((p: { id: string }) => p.id)).toEqual(['c', 'a']);
    expect(tips.map((p: { id: string }) => p.id)).toEqual(['d', 'b']);
  });

  it('czech labels', () => {
    expect(countLabel({ problems_count: 1, tips_count: 5 })).toBe('1 problém · 5 tipů');
    expect(speedLabel(2500)).toBe('2,5 G');
    expect(speedLabel(100)).toBe('100 M');
  });
});

describe('Síť roles (mock mirrors the server)', () => {
  it('kiosk gets the summary and the QR, never the snapshot or settings', async () => {
    const api = createMockNetworkApi({ role: 'kiosk' });
    await expect(api.get()).rejects.toThrow('unauthorized');
    await expect(api.settings()).rejects.toThrow('unauthorized');
    expect((await api.summary()).headline).toBe('Terasa vypadává');
    expect((await api.guestQr()).qr_payload).toContain('WIFI:T:WPA;S:Host demo;');
  });
});

describe('Dnes signal', () => {
  it('only when there is a problem, headline only', async () => {
    const s = await snap('problems');
    const [sig] = networkSignals(s.summary, NOW * 1000);
    expect(sig).toMatchObject({ module: 'network', title: 'Síť · Terasa vypadává (+2 další)' });
    expect(networkSignals((await snap('ok')).summary, NOW * 1000)).toEqual([]);
    expect(networkSignals((await snap('down')).summary, NOW * 1000)[0]!.severity).toBe('warning');
  });
});

describe('Síť V2 (vlastní účet UniFi)', () => {
  const unifiSnap = () =>
    createMockNetworkApi({ scenario: 'problems', unifi: true, now: () => NOW }).get();

  it('signal bars follow the dBm thresholds of the rules', () => {
    expect([-50, -60, -70, -80].map(signalBars)).toEqual([4, 3, 2, 1]);
    expect(signalBars(null)).toBeNull();
  });

  it('radio line shows channel, utilisation and interference only when it matters', () => {
    const base = { band: '5', channel: 44, self_pct: 9, clients: 3, satisfaction: 90 } as const;
    expect(radioText({ ...base, utilization_pct: 68, interference_pct: 59 })).toBe(
      '5 GHz · kanál 44 · 68 % (rušení 59 %)',
    );
    expect(radioText({ ...base, band: '2.4', utilization_pct: 12, interference_pct: 3 })).toBe(
      '2,4 GHz · kanál 44 · 12 %',
    );
  });

  it('source indicator: HA only with a setup hint, HA + UniFi, login problems', async () => {
    const plain = await snap('ok');
    expect(sourceModel(plain)).toMatchObject({ label: 'Zdroj: HA', tone: 'neutral' });
    expect(sourceModel(plain).note).toContain('Síť – UniFi');
    const s = await unifiSnap();
    expect(sourceModel(s)).toEqual({ label: 'Zdroj: HA + UniFi', tone: 'ok', note: null });
    expect(
      sourceModel({ ...s, unifi: { configured: true, status: 'ok', readonly: false } }),
    ).toMatchObject({ tone: 'warn' });
    expect(
      sourceModel({ ...s, unifi: { configured: true, status: 'auth_failed' } }).note,
    ).toContain('heslo');
  });

  it('settings label names the UniFi account and where it comes from', () => {
    expect(unifiAccountLabel({ configured: true, source: 'ha_integration', account: 'ha' })).toBe(
      'Účet: ha (z integrace UniFi)',
    );
    expect(unifiAccountLabel({ configured: true, source: 'manual', account: 'homebrain' })).toBe(
      'Účet: homebrain (vlastní účet)',
    );
    expect(unifiAccountLabel({ configured: false })).toBeNull();
    expect(unifiAccountLabel({ configured: true, source: 'ha_integration', account: null })).toBe(
      'Účet: z integrace UniFi',
    );
  });

  it('missing HA UniFi integration is a calm hint, not a warning', async () => {
    const s = await unifiSnap();
    const m = sourceModel({
      ...s,
      source: 'ha',
      unifi: { configured: true, status: 'unifi_source_missing', source: 'ha_integration' },
    });
    expect(m).toMatchObject({ label: 'Zdroj: HA', tone: 'neutral' });
    expect(m.note).toContain('Integrace UniFi v HA');
    expect(
      sourceModel({
        ...s,
        unifi: { configured: true, status: 'auth_failed', source: 'ha_integration' },
      }).note,
    ).toContain('integraci UniFi v HA');
    // HA's own account is usually an admin: say it once, calmly – HomeBrain still only reads
    const adminHa = sourceModel({
      ...s,
      unifi: { configured: true, status: 'ok', readonly: false, source: 'ha_integration' },
    });
    expect(adminHa.tone).toBe('ok');
    expect(adminHa.note).toContain('jen čte');
  });

  it('mock V2 data fills AP radios, client signal and the new rules', async () => {
    const s = await unifiSnap();
    const rows = loadRows(s).rows;
    expect(rows.find((r) => r.id === 'ap-obyvak')?.radios).toHaveLength(2);
    expect(s.clients.find((c) => c.id === 'c-tablet')?.signal_dbm).toBe(-77);
    expect(s.problems.map((p) => p.rule)).toEqual(
      expect.arrayContaining(['mesh_weak', 'important_weak_signal', 'channel_congested']),
    );
    expect(s.summary.problems_count).toBe(
      s.problems.filter((p) => p.severity === 'critical' || p.severity === 'warning').length,
    );
    const graph = await createMockNetworkApi({ unifi: true, now: () => NOW }).topology();
    expect(graph.meta.source).toBe('ha+unifi');
    const mesh = graph.edges.find((e) => e.to === 'ap-podkrovi');
    expect(mesh?.signal_dbm).toBe(-69);
    expect(
      graph.edges.some((e) => e.from === 'sw-lite' && e.to.startsWith('client:') && !e.assumed),
    ).toBe(true);
  });
});

describe('Gateway formatters', () => {
  it('fmtMbps converts bit/s to Mbit/s', () => {
    expect(fmtMbps(95_000_000)).toBe('95\u00a0Mbit/s');
    expect(fmtMbps(1_500_000)).toBe('2\u00a0Mbit/s');
    expect(fmtMbps(null)).toBe('–');
  });

  it('fmtGb converts bytes to GB with one decimal', () => {
    expect(fmtGb(12_500_000_000)).toBe('12,5\u00a0GB');
    expect(fmtGb(1_000_000_000)).toBe('1,0\u00a0GB');
    expect(fmtGb(null)).toBe('–');
  });

  it('fmtMiB converts bytes to MiB', () => {
    expect(fmtMiB(268_435_456)).toBe('256\u00a0MiB');
    expect(fmtMiB(null)).toBe('–');
  });

  it('gatewayUptimeLabel formats days+hours, hours+min, and minutes', () => {
    expect(gatewayUptimeLabel(14 * 86400 + 7200)).toBe('14\u00a0d\u00a02\u00a0h');
    expect(gatewayUptimeLabel(3 * 3600 + 42 * 60)).toBe('3\u00a0h\u00a042\u00a0min');
    expect(gatewayUptimeLabel(300)).toBe('5\u00a0min');
    expect(gatewayUptimeLabel(null)).toBeNull();
  });

  it('gatewayLoadLevel qualifies the load average: <0,7 nízká, <1,5 střední, else vysoká', () => {
    expect(gatewayLoadLevel(0)).toBe('nízká');
    expect(gatewayLoadLevel(0.42)).toBe('nízká');
    expect(gatewayLoadLevel(0.7)).toBe('střední');
    expect(gatewayLoadLevel(1.49)).toBe('střední');
    expect(gatewayLoadLevel(1.5)).toBe('vysoká');
    expect(gatewayLoadLevel(3.2)).toBe('vysoká');
  });

  it('outagesDurationLabel formats minutes and hours', () => {
    expect(outagesDurationLabel(1800)).toBe('30\u00a0min');
    expect(outagesDurationLabel(5400)).toBe('1\u00a0h\u00a030\u00a0min');
    expect(outagesDurationLabel(7200)).toBe('2\u00a0h');
    expect(outagesDurationLabel(0)).toBeNull();
    expect(outagesDurationLabel(null)).toBeNull();
  });

  it('localTimeHM returns HH:MM string from epoch seconds', () => {
    // 2026-12-04T12:30:00+01:00 (CET) = 1764923400 epoch seconds
    const result = localTimeHM(1764923400);
    expect(result).toBeTruthy();
    expect(result?.length).toBe(5);
    expect(result).toMatch(/^\d{2}:\d{2}$/);
  });

  it('sinceIso returns relative time label', () => {
    const now = Date.now();
    // 30 minutes ago
    const thirtyMinAgo = new Date(now - 30 * 60_000).toISOString();
    expect(sinceIso(thirtyMinAgo, now)).toBe('před\u00a030\u00a0min');
    // 4 hours ago
    const fourHAgo = new Date(now - 4 * 3600_000).toISOString();
    expect(sinceIso(fourHAgo, now)).toBe('před\u00a04\u00a0h');
    expect(sinceIso(null)).toBeNull();
  });

  it('smoothSeriesGw returns input when shorter than buckets', () => {
    const vals = [1, 2, 3];
    expect(smoothSeriesGw(vals)).toEqual([1, 2, 3]);
  });

  it('smoothSeriesGw buckets long series', () => {
    const vals = Array.from({ length: 288 }, (_, i) => i);
    const result = smoothSeriesGw(vals);
    expect(result.length).toBe(72);
  });

  it('seriesMaxGw returns max from raw + current', () => {
    expect(seriesMaxGw([10, 20, 15], 25)).toBe(25);
    expect(seriesMaxGw([10, 20, 15], 5)).toBe(20);
    expect(seriesMaxGw([])).toBeNull();
  });

  it('gateway mock scenarios set configured correctly', async () => {
    const api = createMockNetworkApi({ role: 'owner', gateway: 'gw-ok' });
    const snap = await api.get();
    expect(snap.gateway?.configured).toBe(true);
    expect(snap.gateway?.status).toBe('ok');

    const apiOff = createMockNetworkApi({ role: 'owner', gateway: 'gw-off' });
    const snapOff = await apiOff.get();
    expect(snapOff.gateway?.configured).toBe(false);
  });

  it('gw-internet-down: internet problem in snap.problems, internet online=false', async () => {
    const api = createMockNetworkApi({
      role: 'owner',
      scenario: 'ok',
      gateway: 'gw-internet-down',
    });
    const snap = await api.get();
    expect(snap.internet?.online).toBe(false);
    expect(snap.problems.some((p) => p.rule === 'gateway_internet_down')).toBe(true);
    // No double counting
    const internetDownCount = snap.problems.filter((p) => p.id === 'gateway_internet_down').length;
    expect(internetDownCount).toBe(1);
  });

  it('gw-warn: warning problem + outage stats in snap.gateway', async () => {
    const api = createMockNetworkApi({ role: 'owner', scenario: 'ok', gateway: 'gw-warn' });
    const snap = await api.get();
    expect(snap.gateway?.outages?.count_24h).toBe(2);
    expect(snap.gateway?.outages?.availability_7d_pct).toBe(99.6);
    expect(snap.gateway?.latency_ms).toBe(140);
  });

  it('gatewayHistory returns series data for configured gateway', async () => {
    const api = createMockNetworkApi({ role: 'owner', gateway: 'gw-ok', now: () => 100_000 });
    const { gateway } = await api.get();
    const hist = await api.gatewayHistory(24);
    expect(hist.hours).toBe(24);
    expect(hist.series.wan_down?.length).toBeGreaterThan(0);
    expect(hist.series.wan_up?.length).toBeGreaterThan(0);
    expect(hist.series.wan_down?.at(-1)?.[1]).toBe(gateway?.wan_down_bps);
    expect(hist.series.wan_up?.at(-1)?.[1]).toBe(gateway?.wan_up_bps);
    expect(await api.gatewayHistory(24)).toEqual(hist);
  });
});

// ─── Item 1: problemDevice helper (all 5 kinds + null cases) ─────────────────

describe('problemDevice (item 1)', () => {
  const NOW = 1_800_000_000;

  it('ap kind resolves to the AP device', async () => {
    const s = await createMockNetworkApi({ scenario: 'problems', now: () => NOW }).get();
    const p = s.problems.find((x) => x.target.kind === 'ap' && x.target.id === 'ap-terasa')!;
    const dev = problemDevice(p, s);
    expect(dev?.id).toBe('ap-terasa');
    expect(dev?.name).toBe('Terasa');
  });

  it('switch kind resolves to the switch device', async () => {
    const s = await createMockNetworkApi({ scenario: 'problems', now: () => NOW }).get();
    const p = s.problems.find((x) => x.target.kind === 'switch' && x.target.id === 'sw-lite')!;
    const dev = problemDevice(p, s);
    expect(dev?.id).toBe('sw-lite');
    expect(dev?.name).toBe('USW Lite 16');
  });

  it('port kind resolves to the parent switch (sw-lite:6 → sw-lite)', async () => {
    const s = await createMockNetworkApi({ scenario: 'problems', now: () => NOW }).get();
    const p = s.problems.find((x) => x.target.kind === 'port' && x.target.id === 'sw-lite:6')!;
    expect(p).toBeTruthy();
    const dev = problemDevice(p, s);
    expect(dev?.id).toBe('sw-lite');
  });

  it('radio kind resolves to the parent AP (ap-obyvak:5 → ap-obyvak)', async () => {
    const s = await createMockNetworkApi({
      scenario: 'problems',
      unifi: true,
      now: () => NOW,
    }).get();
    const p = s.problems.find((x) => x.target.kind === 'radio' && x.target.id === 'ap-obyvak:5')!;
    expect(p).toBeTruthy();
    const dev = problemDevice(p, s);
    expect(dev?.id).toBe('ap-obyvak');
    expect(dev?.name).toBe('Obývák');
  });

  it('gateway kind returns null (not a NetDevice)', async () => {
    const s = await createMockNetworkApi({
      scenario: 'ok',
      gateway: 'gw-warn',
      now: () => NOW,
    }).get();
    const gwProblem = s.problems.find((x) => x.target.kind === 'gateway');
    if (gwProblem) expect(problemDevice(gwProblem, s)).toBeNull();
  });

  it('client / internet / firmware targets return null', async () => {
    const s = await createMockNetworkApi({ scenario: 'problems', now: () => NOW }).get();
    const client = s.problems.find((x) => x.target.kind === 'client')!;
    const firmware = s.problems.find((x) => x.target.kind === 'firmware')!;
    const internet = { ...s.problems[0]!, target: { kind: 'internet', id: 'internet' } };
    expect(problemDevice(client, s)).toBeNull();
    expect(problemDevice(firmware, s)).toBeNull();
    expect(problemDevice(internet, s)).toBeNull();
  });
});

// ─── Item 3: deviceWorstSeverity (Obývák radio dot) ─────────────────────────

describe('deviceWorstSeverity (item 3)', () => {
  const NOW = 1_800_000_000;

  it('Obývák AP gets warning severity from radio problem (channel_congested)', async () => {
    const s = await createMockNetworkApi({
      scenario: 'problems',
      unifi: true,
      now: () => NOW,
    }).get();
    // ap-obyvak has only a radio problem (channel_congested:ap-obyvak:5), no direct ap target
    expect(deviceWorstSeverity('ap-obyvak', s)).toBe('warning');
  });

  it('ap-terasa gets warning from direct ap problem', async () => {
    const s = await createMockNetworkApi({ scenario: 'problems', now: () => NOW }).get();
    expect(deviceWorstSeverity('ap-terasa', s)).toBe('warning');
  });

  it('sw-lite gets worst severity from port and switch problems (warning)', async () => {
    const s = await createMockNetworkApi({ scenario: 'problems', now: () => NOW }).get();
    // sw-lite has port problem (warning) and poe_near_budget (notice); worst = warning
    expect(deviceWorstSeverity('sw-lite', s)).toBe('warning');
  });

  it('ap-dilna has no problems in problems scenario (non-unifi)', async () => {
    const s = await createMockNetworkApi({ scenario: 'problems', now: () => NOW }).get();
    expect(deviceWorstSeverity('ap-dilna', s)).toBeNull();
  });

  it('floorRows uses deviceTone so Obývák AP.problem includes radio severity and channel load', async () => {
    const s = await createMockNetworkApi({
      scenario: 'problems',
      unifi: true,
      now: () => NOW,
    }).get();
    const rows = floorRows(s);
    const f0 = rows.find((r) => r.id === 'f0')!;
    const obyvak = f0.aps.find((a) => a.id === 'ap-obyvak')!;
    expect(obyvak.problem).toBe('critical');
  });

  it('firmwareDevices returns up to 3 devices with fw.update', async () => {
    const s = await createMockNetworkApi({ scenario: 'problems', now: () => NOW }).get();
    const devs = firmwareDevices(s);
    // problems scenario: ap-podkrovi and sw-flex have updates
    expect(devs.length).toBeGreaterThanOrEqual(2);
    expect(devs.every((d) => d.fw?.update)).toBe(true);
    expect(devs.length).toBeLessThanOrEqual(3);
    // role is attached
    expect(devs.some((d) => d.role === 'ap')).toBe(true);
    expect(devs.some((d) => d.role === 'switch')).toBe(true);
  });
});

// ─── Items 1–2: effectiveSeverity and severity-ordered hero ──────────────────

describe('effectiveSeverity and severity-ordered hero (items 1–2)', () => {
  const NOW = 1_800_000_000;
  const unifiSnap = () =>
    createMockNetworkApi({ scenario: 'problems', unifi: true, now: () => NOW }).get();

  it('channel_congested on Obývák escalates to critical (AP has crit load tone)', async () => {
    const s = await unifiSnap();
    const p = s.problems.find((x) => x.id === 'channel_congested:ap-obyvak:5')!;
    expect(p).toBeTruthy();
    expect(effectiveSeverity(p, s)).toBe('critical');
  });

  it('ap-terasa (flapping, warn load) stays warning', async () => {
    const s = await unifiSnap();
    const p = s.problems.find((x) => x.id === 'ap-terasa')!;
    expect(effectiveSeverity(p, s)).toBe('warning');
  });

  it('splitProblems with snap puts critical-eff problems first; stable within group', async () => {
    const s = await unifiSnap();
    const { serious } = splitProblems(s.problems, s);
    // channel_congested has effective critical → first
    expect(serious[0]!.id).toBe('channel_congested:ap-obyvak:5');
    // remaining serious are all effective warning
    expect(serious.slice(1).every((p) => effectiveSeverity(p, s) === 'warning')).toBe(true);
  });

  it('heroModel names Obývák channel problem, red, with 5-more context', async () => {
    const s = await unifiSnap();
    const hero = heroModel(s);
    expect(hero.headline).toBe('Obývák: rušený kanál 44 (5 GHz)');
    expect(hero.severity).toBe('critical');
    expect(hero.topId).toBe('channel_congested:ap-obyvak:5');
    // 6 serious total → 5 more
    expect(hero.context).toContain('5 dalších problémů');
  });
});
