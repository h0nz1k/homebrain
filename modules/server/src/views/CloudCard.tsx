/**
 * CloudSection – one section per cloud backup location (Google Drive) in the Server module.
 *
 * Shows: section header (cloud drawing, label, status pill, folder link), an explicit status
 * line also when healthy, and two blocks side by side: storage of the account and the Home
 * Assistant backups stored there. Another backup source (NAS → Drive) would be one more
 * `srv-cloud-block`.
 *
 * Read-only: no backup is started or deleted from here. Which findings exist is decided by the
 * backend rules; this file only words and lays them out. Rendered by ServerView after the NAS
 * sections when `snap.cloud?.status !== 'off'`.
 */
import { Card, Icon, Pill } from '@homebrain/ui';
import {
  ageLabel,
  agoLabel,
  barTone,
  cloudAnchor,
  cloudStatus,
  cloudStatusLines,
  copiesLabel,
  dayTimeLabel,
  fmtBytes,
  fmtPct,
  hoursSince,
  NB,
  safeDriveUrl,
  type BarTone,
} from '../format.js';
import type { CloudItem } from '../types.js';
import { Bar } from './parts.js';

const STORAGE_LIMITS: [number, number] = [85, 95];

/** Own line drawing of a cloud with an upload arrow; no vendor artwork. */
export function CloudIcon({ size = 40 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      focusable="false"
      data-testid="server-cloud-icon"
    >
      <path
        d="M19 48a12 12 0 0 1-2.2-23.8A16 16 0 0 1 47.6 21 13.5 13.5 0 0 1 46.5 48Z"
        fill="var(--hb-dev-body)"
        stroke="var(--hb-dev-edge)"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <path
        d="M32 42V28m-6 6 6-6 6 6"
        stroke="var(--hb-dev-accent)"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const LINE_ICON: Record<BarTone, 'check' | 'alert' | 'critical' | 'info'> = {
  ok: 'check',
  warn: 'alert',
  crit: 'critical',
  neutral: 'info',
};

/** Label + value pair of a block; `sub` is a quieter second line (age, note). */
function Fact({
  label,
  value,
  sub,
  tone,
  testId,
}: {
  label: string;
  value: string;
  sub?: string | null;
  tone?: 'warn' | 'crit';
  testId: string;
}) {
  return (
    <div data-tone={tone}>
      <dt>{label}</dt>
      <dd data-testid={testId}>
        {value}
        {sub && <small>{sub}</small>}
      </dd>
    </div>
  );
}

function StorageBlock({ item, now }: { item: CloudItem; now?: number }) {
  const { storage } = item;
  const tone = barTone(storage.percent, STORAGE_LIMITS);
  const age = hoursSince(storage.updated_at, now);
  return (
    <section className="srv-cloud-block" data-testid="server-cloud-storage">
      <h3>Úložiště</h3>
      {storage.state === 'unavailable' ? (
        <p className="srv-note" data-testid="server-cloud-storage-note">
          Údaje o úložišti nejsou k dispozici
        </p>
      ) : (
        <>
          {storage.percent != null && (
            <div
              className="srv-cloud-meter"
              data-tone={tone === 'warn' || tone === 'crit' ? tone : undefined}
            >
              <div className="srv-row-head">
                <b>Zaplněno</b>
                <span className="srv-row-val" data-testid="server-cloud-percent">
                  {fmtPct(storage.percent)}
                </span>
              </div>
              <Bar value={storage.percent} tone={tone} label={`Zaplnění ${item.label}`} />
            </div>
          )}
          <dl className="srv-cloud-facts">
            <Fact
              label="Využito"
              value={
                storage.total_bytes != null
                  ? `${fmtBytes(storage.used_bytes, 2)} z${NB}${fmtBytes(storage.total_bytes, 2)}`
                  : fmtBytes(storage.used_bytes, 2)
              }
              testId="server-cloud-used"
            />
            {storage.free_bytes != null ? (
              <Fact
                label="Volné místo"
                value={fmtBytes(storage.free_bytes, 2)}
                tone={tone === 'warn' || tone === 'crit' ? tone : undefined}
                testId="server-cloud-free"
              />
            ) : (
              <Fact label="Limit úložiště" value="Bez limitu" testId="server-cloud-free" />
            )}
            {storage.backups_bytes != null && (
              <Fact
                label="Zálohy Home Assistantu"
                value={fmtBytes(storage.backups_bytes, 2)}
                testId="server-cloud-backups-size"
              />
            )}
            {storage.drive_bytes != null && (
              <Fact
                label="Soubory na Disku"
                value={fmtBytes(storage.drive_bytes, 2)}
                testId="server-cloud-drive-size"
              />
            )}
            {storage.trash_bytes != null && (
              <Fact
                label="Koš"
                value={fmtBytes(storage.trash_bytes, 2)}
                testId="server-cloud-trash-size"
              />
            )}
          </dl>
          {age != null && (
            <p
              className="srv-micro srv-cloud-age"
              data-stale={storage.state === 'stale' || undefined}
              data-testid="server-cloud-storage-age"
            >
              {storage.state === 'stale'
                ? `Údaje jsou staré ${ageLabel(age)}`
                : `Údaje ${agoLabel(age)}`}
            </p>
          )}
        </>
      )}
    </section>
  );
}

function BackupsBlock({
  item,
  timeZone,
  now,
}: {
  item: CloudItem;
  timeZone?: string;
  now?: number;
}) {
  const { backups } = item;
  const { last } = backups;
  const [warn, crit] = backups.limits_hours;
  const judged = backups.target !== false;
  const ageTone =
    last && judged
      ? last.age_hours > crit
        ? 'crit'
        : last.age_hours > warn
          ? 'warn'
          : undefined
      : undefined;
  const read = hoursSince(backups.read_at, now);
  let note: string | null = null;
  if (backups.state === 'loading') note = 'Načítám stav záloh';
  else if (backups.state === 'unknown') note = 'Stav záloh nelze zjistit';
  else if (backups.state === 'error') note = `${item.label} neodpovídá, zálohy nelze ověřit`;
  return (
    <section className="srv-cloud-block" data-testid="server-cloud-backups">
      <h3>Zálohy Home Assistantu</h3>
      {backups.running && (
        <p className="srv-cloud-running" data-testid="server-cloud-running">
          <Icon name="clock" size={16} />
          Záloha právě probíhá
        </p>
      )}
      {note ? (
        <p className="srv-note" data-testid="server-cloud-backups-note">
          {note}
        </p>
      ) : (
        <dl className="srv-cloud-facts">
          <Fact
            label="Poslední záloha"
            value={last ? (dayTimeLabel(last.date, timeZone, now) ?? '–') : 'Žádná'}
            sub={last ? agoLabel(last.age_hours) : null}
            tone={last ? ageTone : judged ? 'crit' : undefined}
            testId="server-cloud-last"
          />
          {last && (
            <Fact
              label="Velikost"
              value={fmtBytes(last.size_bytes, 2)}
              testId="server-cloud-size"
            />
          )}
          {last && (
            <Fact
              label="Šifrování"
              value={last.encrypted ? 'Šifrovaná' : 'Nešifrovaná'}
              tone={last.encrypted || !judged ? undefined : 'warn'}
              testId="server-cloud-encrypted"
            />
          )}
          {backups.copies != null && (
            <Fact
              label="Automatické kopie"
              value={copiesLabel(backups.copies, backups.retention)}
              testId="server-cloud-copies"
            />
          )}
          {judged && (
            <Fact
              label="Další záloha"
              value={dayTimeLabel(backups.next, timeZone, now) ?? 'Není naplánovaná'}
              testId="server-cloud-next"
            />
          )}
        </dl>
      )}
      {read != null && !note && (
        <p className="srv-micro srv-cloud-age" data-testid="server-cloud-backups-age">
          Stav ověřen {agoLabel(read)}
        </p>
      )}
    </section>
  );
}

/** Section of one cloud location: header, status lines, storage and backups blocks. */
export function CloudSection({
  item,
  timeZone,
  now,
}: {
  item: CloudItem;
  timeZone?: string;
  /** Injected in tests; ages and „dnes/včera“ are relative to it (default: the current time). */
  now?: number;
}) {
  const anchor = cloudAnchor(item.id);
  const status = cloudStatus(item.status);
  const url = safeDriveUrl(item.url);
  const lines = cloudStatusLines(item);
  return (
    <section
      id={anchor}
      className="srv-device-section srv-cloud-section"
      aria-labelledby={`${anchor}-heading`}
      data-testid="server-cloud-section"
      data-status={item.status}
      tabIndex={-1}
    >
      <div className="srv-section-header srv-section-header--nas">
        <span className="srv-sh-icon">
          <CloudIcon />
        </span>
        <h2 id={`${anchor}-heading`} className="srv-sh-name" data-testid="server-cloud-name">
          {item.label}
        </h2>
        <span className="srv-sh-status">
          <Pill tone={status.tone} dot data-testid="server-cloud-status">
            {status.label}
          </Pill>
        </span>
        {url && (
          <span className="srv-sh-right">
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="srv-nas-dsm-link srv-cloud-link"
              data-testid="server-cloud-link"
            >
              Otevřít na Disku
              <Icon name="arrow" size={14} />
            </a>
          </span>
        )}
        <p className="srv-sh-role" data-testid="server-cloud-role">
          Cloudové úložiště{NB}· zálohy Home Assistantu
        </p>
      </div>
      <Card
        className="srv-panel srv-cloud-card"
        data-testid="server-cloud-card"
        data-tone={status.tone === 'warn' || status.tone === 'crit' ? status.tone : undefined}
      >
        <ul className="srv-cloud-status" data-testid="server-cloud-lines">
          {lines.map((line) => (
            <li key={`${line.kind}-${line.text}`} data-tone={line.tone} data-kind={line.kind}>
              <Icon name={LINE_ICON[line.tone]} size={18} />
              <span>{line.text}</span>
            </li>
          ))}
        </ul>
        <div className="srv-cloud-blocks">
          <StorageBlock item={item} now={now} />
          <BackupsBlock item={item} timeZone={timeZone} now={now} />
        </div>
      </Card>
    </section>
  );
}
