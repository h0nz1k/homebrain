import { Card, DeviceIcon, Icon, Pill } from '@homebrain/ui';
import { useEffect, useState } from 'react';
import type { ServerApi } from '../api.js';
import { fmtNum, fmtPct, NB, printerSupplyWarning, uptimeLabel } from '../format.js';
import type { PrinterColor, PrinterItem, ServerHistory } from '../types.js';
import { Bar, Trend } from './parts.js';

const states = {
  idle: { label: 'Nečinná', tone: 'neutral', icon: 'idle' },
  printing: { label: 'Tiskne', tone: 'ok', icon: 'running' },
  stopped: { label: 'Zastavená', tone: 'warn', icon: 'error' },
} as const;

/** Paint the wide solid traces first; the dashed magenta and yellow interleave on top of them. */
const tonerTraceOrder: Record<PrinterColor, number> = {
  neutral: 0,
  black: 1,
  cyan: 2,
  magenta: 3,
  yellow: 4,
};

/**
 * Name the supplies whose levels coincide, because their chart traces overlap into one stripe.
 * Returns undefined when every known level is distinct; unknown levels are never grouped.
 */
export function coincidentTonerNote(toners: PrinterItem['toners']): string | undefined {
  const groups = new Map<number, string[]>();
  for (const { label, level } of toners) {
    if (level == null) continue;
    groups.set(level, [...(groups.get(level) ?? []), label]);
  }
  const notes = [...groups]
    .filter(([, labels]) => labels.length > 1)
    .map(
      ([level, labels]) =>
        `${labels.slice(0, -1).join(', ')} a ${labels.at(-1)}: shodně ${fmtPct(level)}`,
    );
  return notes.length ? notes.join(' · ') : undefined;
}

/** Use the same IPP status in the card and the device overview. */
export function printerStatus(state: PrinterItem['state']) {
  return state
    ? states[state]
    : ({ label: 'Stav nedostupný', tone: 'neutral', icon: undefined } as const);
}

/** Present a read-only IPP snapshot and load its toner and page-count history. */
export function PrinterCard({
  item,
  api,
  updatedAt,
}: {
  item: PrinterItem;
  api: ServerApi | null;
  updatedAt?: string;
}) {
  const [history, setHistory] = useState<ServerHistory | null>(null);
  const { id, toners, counters, info } = item;
  const hasStatistics = toners.length > 0 || Object.keys(counters).length > 0;

  useEffect(() => {
    if (!api || !hasStatistics) return;
    let active = true;
    const load = () => {
      void api.history(24, { printer: id }).then(
        (result) => {
          if (active) setHistory(result);
        },
        () => {
          if (active) setHistory((previous) => previous ?? { hours: 720, series: {} });
        },
      );
    };
    load();
    const timer = window.setInterval(load, 60 * 60_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [api, id, hasStatistics]);

  const status = printerStatus(item.state);
  const pageCounts = [
    { label: 'Celkem', value: counters.total },
    { label: 'Černobílé', value: counters.mono },
    { label: 'Barevně', value: counters.color },
    { label: `Za 7${NB}dní`, value: history?.pages?.days_7.total },
    { label: `Za 30${NB}dní`, value: history?.pages?.days_30.total, wide: true },
  ].filter(({ value }) => value != null);
  const details = [
    { label: 'Model', value: item.model },
    { label: 'Sériové číslo', value: info.serial && `…${info.serial}` },
    { label: 'Firmware', value: info.firmware },
    { label: 'Informace', value: info.description },
    { label: 'Formáty', value: info.formats.join(', ') },
    { label: 'Doba běhu', value: uptimeLabel(item.uptime)?.replace(/^běží /, '') },
    { label: 'Hostitel', value: info.host },
  ].filter(({ value }) => value);
  const [first, ...rest] = [...toners].sort(
    (a, b) => tonerTraceOrder[a.color] - tonerTraceOrder[b.color],
  );
  const metric = ({ id, color, label }: PrinterItem['toners'][number]) => ({
    series: id,
    color,
    label,
  });

  return (
    <Card
      className="srv-panel srv-printer-card"
      data-testid="server-printer-card"
      data-tone={item.low ? 'warn' : undefined}
      id={`server-printer-${id}`}
      tabIndex={-1}
      aria-labelledby={`server-printer-heading-${id}`}
    >
      <header className="srv-panel-head srv-printer-head">
        <div className="srv-printer-title">
          <DeviceIcon kind="printer" size={40} state={status.icon} />
          <div>
            <h2 id={`server-printer-heading-${id}`}>{item.name}</h2>
            {item.model && <p className="srv-micro">{item.model}</p>}
          </div>
        </div>
        <Pill tone={status.tone} dot>
          {status.label}
        </Pill>
      </header>
      {item.message && <p className="srv-sub">{item.message}</p>}
      {item.low && (
        <ul className="srv-printer-warnings">
          {toners
            .filter(({ is_low }) => is_low)
            .map(({ id, label, level, type }) => (
              <li key={id}>
                <Icon name="alert" size={16} />
                {printerSupplyWarning(label, level, type)}
              </li>
            ))}
        </ul>
      )}
      {first && (
        <section>
          <h3>Náplně</h3>
          <ul className="srv-printer-toners">
            {toners.map(({ id, color, label, level, low, is_low }) => (
              <li
                key={id}
                data-supply-color={color}
                data-warning={is_low || (level != null && level <= 15) || undefined}
              >
                <span>{label}</span>
                <strong>{fmtPct(level)}</strong>
                {level != null && (
                  <Bar value={level} tone="neutral" label={label} threshold={low} />
                )}
                {low != null && <small>Dochází při {fmtPct(low)}</small>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {pageCounts.length > 0 && (
        <section className="srv-printer-pages">
          <h3>Vytištěné strany</h3>
          <dl className="srv-printer-counts">
            {pageCounts.map(({ label, value, wide }) => (
              <div key={label} data-wide={wide || undefined}>
                <dt>{label}</dt>
                <dd>{fmtNum(value, 0)}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {first && (
        <Trend
          history={history}
          metrics={[metric(first), ...rest.map(metric)]}
          format={fmtPct}
          title="Vývoj náplní"
          updatedAt={updatedAt}
          monthly
          showTitle
          note={coincidentTonerNote(toners)}
          testId="server-printer-trend"
        />
      )}
      {details.length > 0 && (
        <details className="srv-printer-details">
          <summary>Podrobnosti</summary>
          <dl>
            {details.map(({ label, value }) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </Card>
  );
}
