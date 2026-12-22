import { describe, expect, it } from 'vitest';
import {
  ageLabel,
  agoLabel,
  cloudAnchor,
  cloudIssueText,
  cloudStatus,
  cloudStatusLines,
  copiesLabel,
  dayTimeLabel,
  heroModel,
  hoursSince,
  isHostReason,
  safeDriveUrl,
} from './format.js';
import { createMockSnapshot, type CloudScenario } from './mock.js';
import type { CloudIssue } from './types.js';

const NB = '\xa0';
const item = (scenario: CloudScenario) => createMockSnapshot(scenario).cloud!.items[0]!;
const lines = (scenario: CloudScenario) => cloudStatusLines(item(scenario)).map((l) => l.text);

describe('cloud: formáty', () => {
  it('stáří skloňuje minuty, hodiny a dny', () => {
    expect(ageLabel(0.5)).toBe(`30${NB}minut`);
    expect(ageLabel(1)).toBe(`1${NB}hodina`);
    expect(ageLabel(2.9)).toBe(`2${NB}hodiny`);
    expect(ageLabel(41.7)).toBe(`41${NB}hodin`);
    expect(ageLabel(47.9)).toBe(`47${NB}hodin`);
    expect(ageLabel(48)).toBe(`48${NB}hodin`);
    expect(ageLabel(72)).toBe(`3${NB}dny`);
    expect(ageLabel(24 * 5)).toBe(`5${NB}dní`);
  });

  it('„před…“ používá sedmý pád', () => {
    expect(agoLabel(0.001)).toBe('právě teď');
    expect(agoLabel(1 / 60)).toBe(`před 1${NB}minutou`);
    expect(agoLabel(0.2)).toBe(`před 12${NB}minutami`);
    expect(agoLabel(1.5)).toBe(`před 1${NB}hodinou`);
    expect(agoLabel(7)).toBe(`před 7${NB}hodinami`);
    expect(agoLabel(72)).toBe(`před 3${NB}dny`);
  });

  it('den a čas počítá v pásmu Home Assistantu, ne prohlížeče', () => {
    const now = Date.parse('2026-12-20T11:00:00Z');
    expect(dayTimeLabel('2026-12-20T04:12:00Z', 'Europe/Prague', now)).toBe(`dnes v${NB}5:12`);
    expect(dayTimeLabel('2026-12-19T04:12:00Z', 'Europe/Prague', now)).toBe(`včera v${NB}5:12`);
    expect(dayTimeLabel('2026-12-21T04:00:00Z', 'Europe/Prague', now)).toBe(`zítra v${NB}5:00`);
    expect(dayTimeLabel('2026-12-17T04:12:00Z', 'Europe/Prague', now)).toBe(`17. 12. v${NB}5:12`);
    expect(dayTimeLabel('2025-12-17T04:12:00Z', 'Europe/Prague', now)).toBe(
      `17. 12. 2025 v${NB}5:12`,
    );
    // 23:30 UTC is already tomorrow in Prague but still today in New York.
    expect(dayTimeLabel('2026-12-20T23:30:00Z', 'Europe/Prague', now)).toBe(`zítra v${NB}0:30`);
    expect(dayTimeLabel('2026-12-20T23:30:00Z', 'America/New_York', now)).toBe(`dnes v${NB}18:30`);
    expect(dayTimeLabel('2026-12-20T04:12:00Z', 'Neznámé/Pásmo', now)).toMatch(/ v\xa0\d/);
    expect(dayTimeLabel(null, 'Europe/Prague', now)).toBeNull();
    expect(dayTimeLabel('nesmysl', 'Europe/Prague', now)).toBeNull();
  });

  it('kopie: s retencí „z N kopií“, bez ní správné množné číslo', () => {
    expect(copiesLabel(3, 14)).toBe(`3${NB}z${NB}14${NB}kopií`);
    expect(copiesLabel(1, 1)).toBe(`1${NB}z${NB}1${NB}kopií`);
    expect(copiesLabel(1, null)).toBe(`1${NB}kopie`);
    expect(copiesLabel(3, null)).toBe(`3${NB}kopie`);
    expect(copiesLabel(5, null)).toBe(`5${NB}kopií`);
    expect(copiesLabel(0, null)).toBe(`0${NB}kopií`);
  });

  it('hoursSince vrací hodiny nebo null', () => {
    const now = Date.parse('2026-12-20T12:00:00Z');
    expect(hoursSince('2026-12-20T09:30:00Z', now)).toBe(2.5);
    expect(hoursSince('2026-12-20T13:00:00Z', now)).toBe(0);
    expect(hoursSince(null, now)).toBeNull();
    expect(hoursSince('nesmysl', now)).toBeNull();
  });

  it('věty nálezů nesou naměřený fakt a žádný kód', () => {
    const text = (kind: CloudIssue['kind'], value: number | null = null) =>
      cloudIssueText({ kind, value }, 'Google Drive');
    expect(text('cloud_backup_stale', 41.4)).toBe(`Záloha na Google Drive je stará 41${NB}hodin`);
    expect(text('cloud_backup_stale', 1)).toBe(`Záloha na Google Drive je stará 1${NB}hodinu`);
    expect(text('cloud_backup_stale', 96)).toBe(`Záloha na Google Drive je stará 4${NB}dny`);
    expect(text('cloud_backup_missing')).toBe('Na Google Drive není žádná záloha');
    expect(text('cloud_backup_failed')).toBe('Poslední záloha se na Google Drive nenahrála');
    expect(text('cloud_agent_error')).toBe('Google Drive neodpovídá, zálohy nelze ověřit');
    expect(text('cloud_backup_unencrypted')).toBe('Poslední záloha na Google Drive není šifrovaná');
    expect(text('cloud_storage', 87.4)).toBe(`Google Drive je zaplněný na${NB}87${NB}%`);
    expect(text('cloud_unreadable', 7.5)).toBe(
      `Stav záloh na Google Drive nelze zjistit už 7${NB}hodin`,
    );
    expect(text('cloud_not_target')).toBe('Automatické zálohy se na Google Drive neukládají');
    for (const kind of [
      'cloud_backup_stale',
      'cloud_backup_missing',
      'cloud_storage',
      'cloud_unreadable',
    ] as const)
      expect(text(kind, 90)).not.toMatch(/cloud_|undefined|null|NaN/);
  });

  it('odkaz na složku jen pro https na drive.google.com', () => {
    const url = 'https://drive.google.com/drive/folders/demo-folder-0001';
    expect(safeDriveUrl(url)).toBe(url);
    for (const bad of [
      'http://drive.google.com/drive/folders/a',
      'https://drive.google.com.example.com/a',
      'https://example.com/?u=drive.google.com',
      'https://drive.google.com:8443/a',
      'javascript:alert(1)',
      'nesmysl',
      '',
      null,
    ])
      expect(safeDriveUrl(bad)).toBeNull();
  });

  it('stav má vždy text, ne jen barvu', () => {
    expect(cloudStatus('ok')).toEqual({ label: 'V pořádku', tone: 'ok' });
    expect(cloudStatus('warning')).toEqual({ label: 'Pozor', tone: 'warn' });
    expect(cloudStatus('critical')).toEqual({ label: 'Kritické', tone: 'crit' });
    expect(cloudStatus('unknown').label).toBe('Neznámý stav');
    expect(cloudStatus('loading').label).toBe('Načítám');
    expect(cloudStatus('info').tone).toBe('neutral');
  });
});

describe('cloud: stavové řádky a mock', () => {
  it('zdravý stav je vyslovený', () => {
    expect(lines('cloud-ok')).toEqual(['Zálohy jsou v pořádku']);
    expect(lines('cloud-nolimit')).toEqual(['Zálohy jsou v pořádku']);
    expect(lines('cloud-running')).toEqual(['Zálohy jsou v pořádku']);
  });

  it('problémy mají vlastní větu', () => {
    expect(lines('cloud-stale')).toEqual([`Záloha na Google Drive je stará 41${NB}hodin`]);
    expect(lines('cloud-missing')).toEqual(['Na Google Drive není žádná záloha']);
    expect(lines('cloud-unencrypted')).toEqual(['Poslední záloha na Google Drive není šifrovaná']);
    expect(lines('cloud-storage-warn')).toEqual([
      `Google Drive je zaplněný na${NB}88${NB}%`,
      'Zálohy jsou v pořádku',
    ]);
    expect(lines('cloud-loading')).toEqual(['Načítám stav záloh']);
    expect(lines('cloud-error')).toEqual([
      `Stav záloh na Google Drive nelze zjistit už 7${NB}hodin`,
    ]);
  });

  it('nejhorší nález je první a info nepřebije varování', () => {
    const base = item('cloud-ok');
    const result = cloudStatusLines({
      ...base,
      issues: [
        { kind: 'cloud_storage', level: 'warning', value: 90 },
        { kind: 'cloud_backup_missing', level: 'critical', value: null },
      ],
    });
    expect(result.map((line) => line.tone)).toEqual(['crit', 'warn']);
    const info = cloudStatusLines({
      ...base,
      backups: { ...base.backups, target: false },
      issues: [{ kind: 'cloud_not_target', level: 'info', value: null }],
    });
    expect(info).toEqual([
      {
        text: 'Automatické zálohy se na Google Drive neukládají',
        tone: 'neutral',
        kind: 'cloud_not_target',
      },
    ]);
  });

  it('čísla mocku si odpovídají', () => {
    for (const scenario of ['cloud-ok', 'cloud-stale', 'cloud-storage-warn'] as const) {
      const { storage, backups } = item(scenario);
      expect(storage.used_bytes! + storage.free_bytes!).toBeCloseTo(storage.total_bytes!, 0);
      expect(storage.percent).toBeCloseTo((storage.used_bytes! / storage.total_bytes!) * 100, 1);
      expect(storage.backups_bytes).toBeCloseTo(backups.copies! * backups.last!.size_bytes, 0);
      expect(storage.backups_bytes!).toBeLessThan(storage.used_bytes!);
      expect(backups.copies!).toBeLessThanOrEqual(backups.retention!);
    }
    expect(item('cloud-nolimit').storage.total_bytes).toBeNull();
    expect(item('cloud-missing').backups.copies).toBe(0);
    expect(createMockSnapshot('cloud-off').cloud).toEqual({ status: 'off', items: [] });
  });

  it('cloud-ok je celá stránka s NAS a tiskárnou a verdiktem V pořádku', () => {
    const snap = createMockSnapshot('cloud-ok');
    expect(snap.nas?.items).toHaveLength(1);
    expect(snap.printers).toHaveLength(1);
    expect(snap.proxmox?.status).toBe('ok');
    expect(snap.verdict).toEqual({ severity: 'ok', reasons: [] });
  });
});

describe('cloud: hero verdikt', () => {
  it('stará záloha je hlavní důvod s cílem na kartu', () => {
    const snap = createMockSnapshot('cloud-stale');
    const hero = heroModel(snap);
    expect(hero.tone).toBe('warn');
    expect(hero.headline).toBe(`Záloha na Google Drive je stará 41${NB}hodin`);
    expect(hero.target).toBe(cloudAnchor(snap.cloud!.items[0]!.id));
  });

  it('chybějící záloha je kritická', () => {
    const hero = heroModel(createMockSnapshot('cloud-missing'));
    expect(hero.tone).toBe('crit');
    expect(hero.headline).toBe('Na Google Drive není žádná záloha');
  });

  it('další důvody jsou v seznamu malým písmenem, název zůstává', () => {
    const snap = createMockSnapshot('cloud-missing');
    snap.verdict.reasons.push(
      { kind: 'cloud_backup_unencrypted', label: 'Google Drive', value: null, level: 'warning' },
      { kind: 'cloud_storage', label: 'Google Drive', value: 88, level: 'warning' },
    );
    expect(heroModel(snap).more).toEqual([
      'poslední záloha na Google Drive není šifrovaná',
      `Google Drive je zaplněný na${NB}88${NB}%`,
    ]);
  });

  it('důvody cloudu nepatří hostiteli', () => {
    expect(isHostReason({ kind: 'cloud_storage' })).toBe(false);
    expect(isHostReason({ kind: 'nas_volume' })).toBe(false);
    expect(isHostReason({ kind: 'printer_supply' })).toBe(false);
    expect(isHostReason({ kind: 'memory' })).toBe(true);
  });
});
