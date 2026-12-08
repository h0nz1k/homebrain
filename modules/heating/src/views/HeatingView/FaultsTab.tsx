import { Card, Pill, czCount } from '@homebrain/ui';
import { formatFaultTime, hasFaultHistory, splitCounters } from '../../faultHistory.js';
import { fmtNum } from '../../model.js';
import type { HeatingFaultCounter, HeatingSnapshot } from '../../types.js';

function alertSince(iso: string): string {
  return new Date(iso).toLocaleString('cs-CZ', { hour: '2-digit', minute: '2-digit' });
}

function CounterRows({ rows }: { rows: HeatingFaultCounter[] }) {
  return (
    <ul className="ht-kv">
      {rows.map((c) => (
        <li key={c.key} data-testid="heating-fault-counter" data-key={c.key}>
          <span>{c.label}</span>
          <b>{c.value === null ? '–' : `${c.value}×`}</b>
        </li>
      ))}
    </ul>
  );
}

/** Historie poruch: the regulation's own log + emergency counters (hidden on older maps). */
function FaultHistoryCard({ snap }: { snap: HeatingSnapshot }) {
  const history = snap.fault_history;
  const counters = snap.fault_counters;
  const { fired, quiet } = splitCounters(counters);
  const allZero = quiet.every((c) => c.value === 0);
  return (
    <Card className="ht-card ht-fault-history" data-testid="heating-fault-history">
      <header className="ht-ch">
        <h3>Historie poruch</h3>
        {history && history.length > 0 && (
          <span className="ht-muted">
            {czCount(history.length, 'záznam', 'záznamy', 'záznamů')} regulace
          </span>
        )}
      </header>
      {history != null &&
        (history.length ? (
          <ol className="ht-fault-log" data-testid="heating-fault-log">
            {history.map((r, i) => (
              <li key={`${r.ts ?? 'x'}-${r.code}-${i}`} data-testid="heating-fault-record">
                <time className="ht-fault-when" dateTime={r.ts ?? undefined}>
                  {formatFaultTime(r.ts)}
                </time>
                <span className="ht-fault-what">
                  <span className="ht-muted" aria-hidden="true">
                    {' – '}
                  </span>
                  {r.label}
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="ht-fault-empty" data-testid="heating-fault-history-empty">
            Žádné zaznamenané poruchy
          </p>
        ))}
      {counters != null && counters.length > 0 && (
        <section className="ht-fault-counters" data-testid="heating-fault-counters">
          <h4>Havarijní stavy – kolikrát nastaly</h4>
          {fired.length > 0 && <CounterRows rows={fired} />}
          {quiet.length > 0 && (
            <details className="ht-fault-quiet" data-testid="heating-fault-counters-quiet">
              <summary>
                {fired.length === 0 && allZero
                  ? `Žádný havarijní stav nenastal (${czCount(quiet.length, 'čítač', 'čítače', 'čítačů')})`
                  : allZero
                    ? `Bez výskytu: ${quiet.length}`
                    : `Ostatní: ${quiet.length}`}
              </summary>
              <CounterRows rows={quiet} />
            </details>
          )}
        </section>
      )}
      <p className="ht-muted">Záznamy vede regulace sama, HomeBrain je jen zobrazuje.</p>
    </Card>
  );
}

export function FaultsTab({ snap }: { snap: HeatingSnapshot }) {
  const f = snap.faults;
  const critical = f.fatal || f.compressor_block;
  const alerts = snap.alerts ?? [];
  return (
    <>
      {alerts.length > 0 && (
        <Card className="ht-card" data-testid="heating-alerts-list">
          <header className="ht-ch">
            <h3>Upozornění</h3>
          </header>
          <ul className="ht-alerts">
            {alerts.map((a) => (
              <li key={a.id} data-severity={a.severity}>
                <strong>{a.title}</strong>
                <p>{a.body}</p>
                <span className="ht-muted">od {alertSince(a.since)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {f.active.length === 0 && !critical ? (
        <Card className="ht-hero ht-ok" tone="calm" data-testid="heating-faults-ok">
          <div className="ht-hero-copy">
            <Pill tone="ok" dot>
              Bez poruch
            </Pill>
            <h2>Vše v pořádku.</h2>
            <p className="ht-hero-detail">
              Regulace hlídá{' '}
              {czCount(f.monitored, 'čidlo a ochranu', 'čidla a ochrany', 'čidel a ochran')} –
              tlaky, teploty, průtok i kompresor. Jakmile se něco stane, uvidíte to tady i ve Dnes.
            </p>
          </div>
        </Card>
      ) : f.active.length > 0 ? (
        <div className="ht-faults">
          {f.active.map((x) => (
            <Card
              key={x.key}
              tone={critical ? 'critical' : 'warning'}
              className="ht-fault"
              data-testid="heating-fault"
            >
              <Pill tone={critical ? 'crit' : 'warn'} dot>
                {f.fatal ? 'Porucha – topení stojí' : 'Porucha'}
              </Pill>
              <h2>{x.label}</h2>
              {x.since && (
                <p className="ht-muted">
                  od{' '}
                  {new Date(x.since).toLocaleString('cs-CZ', {
                    hour: '2-digit',
                    minute: '2-digit',
                    day: 'numeric',
                    month: 'numeric',
                  })}
                </p>
              )}
              {critical ? (
                <>
                  <p>
                    {f.compressor_block
                      ? 'Kompresor je zablokovaný, aby se nepoškodil. '
                      : 'Regulace kompresor hlídá a podle potřeby ho sama zastaví. '}
                    {!snap.backup_heater.available
                      ? ''
                      : snap.backup_heater.on
                        ? 'Dům teď hřeje záložní elektrické topení – je to dražší, ale doma bude teplo. '
                        : 'Kdyby kompresor stál dlouho, zapne se záložní elektrické topení. '}
                  </p>
                  <p>
                    <b>Co dělat:</b> nic neresetujte. Pokud porucha nezmizí do hodiny nebo se
                    opakuje, zavolejte servis tepelného čerpadla a řekněte mu text poruchy.
                  </p>
                </>
              ) : (
                <p>Potvrďte poruchu na panelu čerpadla.</p>
              )}
            </Card>
          ))}
        </div>
      ) : null}
      {hasFaultHistory(snap) && <FaultHistoryCard snap={snap} />}
      <Card className="ht-card">
        <header className="ht-ch">
          <h3>Co hlídáme</h3>
        </header>
        <ul className="ht-kv">
          <li>
            <span>Poruchové lampy regulace</span>
            <b>{f.monitored}</b>
          </li>
          <li>
            <span>Blokace kompresoru</span>
            <b data-on={f.compressor_block ? '' : undefined}>{f.compressor_block ? 'ano' : 'ne'}</b>
          </li>
          {snap.backup_heater.available && (
            <li>
              <span>Záložní elektrické topení</span>
              <b>{snap.backup_heater.on ? 'hřeje' : 'vypnuto (zapne se jen při poruše)'}</b>
            </li>
          )}
          <li>
            <span>Motohodiny kompresoru</span>
            <b>{fmtNum(snap.heat_pump.motohours, 0)}&nbsp;h</b>
          </li>
        </ul>
      </Card>
    </>
  );
}
