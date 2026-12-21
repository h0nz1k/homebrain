import { useState } from 'react';
import { Breakdown, EmptyState, SegmentedControl } from '@homebrain/ui';
import { localParts } from '../../adapter.js';
import type { EnergyModel } from '../../contract.js';
import { roundedParts } from '../../costs.js';
import type { CostPeriod, Costs, HdoState, TariffSettings } from '../../costs.js';
import { fmt } from './format.js';

export interface CostView {
  costs: Costs | null;
  settings: TariffSettings;
  hdo: HdoState | null;
  status: 'loading' | 'ready' | 'error' | 'unsupported';
}

const kc = (v: number | null | undefined, digits = 0) =>
  v === null || v === undefined || !Number.isFinite(v) ? '–' : `${fmt(v, digits)}\u00a0Kč`;
const clockOf = (ms: number, tz: string) =>
  new Intl.DateTimeFormat('cs-CZ', { hour: 'numeric', minute: '2-digit', timeZone: tz }).format(
    new Date(ms),
  );
const dateOf = (ms: number, tz: string) =>
  new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', timeZone: tz }).format(
    new Date(ms),
  );
const kwh = (v: number, digits = v < 10 ? 2 : 1) => `${fmt(v, digits)}\u00a0kWh`;
const PERIOD_LABEL: Record<CostPeriod, string> = {
  day: 'Dnes zatím za elektřinu',
  month: 'Tento měsíc zatím',
  year: 'Letos zatím',
};
const PERIODS: ReadonlyArray<readonly [CostPeriod, string]> = [
  ['day', 'Dnes'],
  ['month', 'Měsíc'],
  ['year', 'Rok'],
];

function HdoPill({ hdo, model }: { hdo: HdoState; model: EnergyModel }) {
  const tz = model.timeZone;
  const other = hdo.tariff === 'NT' ? 'VT' : 'NT';
  const sameDay =
    hdo.nextChange !== null && localParts(hdo.nextChange, tz).day === localParts(model.now, tz).day;
  return (
    <span className="en-pill en-hdo" data-tariff={hdo.tariff} data-testid="energy-hdo">
      <i className="en-dot" aria-hidden="true" />
      Teď <b>{hdo.tariff === 'NT' ? 'nízký tarif' : 'vysoký tarif'}</b>
      {hdo.nextChange !== null && (
        <span className="en-hdo-next">
          · {other} {sameDay ? 'od' : 'zítra od'} {clockOf(hdo.nextChange, tz)}
        </span>
      )}
    </span>
  );
}

export function CostCard({ cost, model }: { cost: CostView | null; model: EnergyModel }) {
  const [period, setPeriod] = useState<CostPeriod>('day');
  if (!cost) return null;
  const tz = model.timeZone;
  const { costs, settings: s, hdo } = cost;
  const p = costs?.[period];
  const fromLabel =
    p && period !== 'day' ? `od ${dateOf(p.from, tz)}` : p ? `do ${clockOf(model.now, tz)}` : '';
  // Statistics younger than the period: say since when instead of „Letos zatím“.
  const partial = !!p && !p.complete;
  const sinceLabel = p ? `od ${dateOf(p.from, tz)}` : '';
  const spot = p?.spot ?? null;
  const dig = period === 'day' ? 1 : 0;
  // Displayed numbers add up: headline = sum of the rounded breakdown rows (same for kWh and spot).
  const shown = p
    ? roundedParts([p.vtKwh * (s.priceVt ?? 0), p.ntKwh * (s.priceNt ?? 0), p.fixedCost], dig)
    : null;
  const kwhDig = p && p.importKwh < 10 ? 2 : 1;
  const shownKwh = p ? roundedParts([p.vtKwh, p.ntKwh], kwhDig) : null;
  const shownSpot = spot ? roundedParts([spot.energyCost, spot.fixedCost], dig) : null;
  // Difference of the DISPLAYED totals, so the user's own subtraction matches. With full spot
  // coverage the tariff counterpart is the headline itself.
  const diff =
    spot && shownSpot && shown && p
      ? shownSpot.total -
        (Math.abs(spot.tariffTotal - p.total) < 1e-6
          ? shown.total
          : roundedParts([spot.tariffTotal], dig).total)
      : null;
  return (
    <section
      className="en-card en-cost"
      aria-label="Náklady na elektřinu"
      data-testid="energy-costs"
    >
      <header className="en-cost-head">
        <h2 className="en-ct">
          Náklady na elektřinu <small>odhad podle měření střídače</small>
        </h2>
        <div className="en-cost-tools">
          {hdo && <HdoPill hdo={hdo} model={model} />}
          <SegmentedControl
            label="Období"
            hideLabel
            size="sm"
            value={period}
            options={PERIODS}
            onChange={setPeriod}
          />
        </div>
      </header>
      {!costs || !p || !shown || !shownKwh ? (
        <EmptyState
          title={
            cost.status === 'loading'
              ? 'Načítám statistiky…'
              : s.priceVt === null || s.priceNt === null || s.fixedMonthly === null
                ? 'Chybí ceny tarifu'
                : 'Statistiky odběru nejsou k dispozici'
          }
        >
          {cost.status !== 'loading' &&
            'Ceny VT/NT a stálé platby nastavíte ve vazbách modulu Energie (např. pomocné entity input_number).'}
        </EmptyState>
      ) : (
        <div className="en-cost-grid">
          <div className="en-cost-col" data-testid="energy-cost-total">
            <div className="en-cost-hero">
              <strong className="en-cost-v">{kc(shown.total, dig)}</strong>
              {partial && (
                <span
                  className="en-chip en-chip--warn en-cost-partial"
                  data-testid="energy-cost-partial"
                >
                  <span aria-hidden="true">⚠︎</span> jen {sinceLabel.replace(/ /g, '\u00a0')}
                </span>
              )}
            </div>
            <span className="en-sub" data-complete={p.complete ? 'true' : 'false'}>
              {partial
                ? `${sinceLabel} (starší data chybí)`
                : `${PERIOD_LABEL[period].toLocaleLowerCase('cs-CZ')} ${fromLabel}`}{' '}
              · {kwh(shownKwh.total, kwhDig)} ze sítě
            </span>
            {p.savings !== null && (
              <span className="en-cost-save" data-testid="energy-cost-savings">
                <b>FVE a baterie ušetřily {kc(p.savings, dig)}</b>
                <span>
                  {!p.savingsComplete && p.savingsFrom !== null
                    ? `od ${dateOf(p.savingsFrom, tz)} (starší data chybí) · `
                    : ''}
                  dům nemusel odebrat ze sítě {kwh(p.coveredKwh)}
                </span>
              </span>
            )}
          </div>
          <div className="en-cost-col">
            <Breakdown
              label="Rozpis nákladů"
              items={[
                {
                  key: 'vt',
                  label: 'Vysoký tarif',
                  detail: `${kwh(p.vtKwh, kwhDig)} × ${fmt(s.priceVt, 2)} Kč/kWh`,
                  value: kc(shown.parts[0], dig),
                  amount: p.vtKwh * (s.priceVt ?? 0),
                  color: 'var(--hb-warn)',
                },
                {
                  key: 'nt',
                  label: 'Nízký tarif',
                  detail: `${kwh(p.ntKwh, kwhDig)} × ${fmt(s.priceNt, 2)} Kč/kWh`,
                  value: kc(shown.parts[1], dig),
                  amount: p.ntKwh * (s.priceNt ?? 0),
                  color: 'var(--hb-energy-grid)',
                },
                {
                  key: 'fixed',
                  label: 'Stálé platby',
                  detail: `poměrná část z ${kc(s.fixedMonthly)}/měs.`,
                  value: kc(shown.parts[2], dig),
                  amount: p.fixedCost,
                  color: 'var(--hb-t3)',
                },
              ]}
            />
          </div>
        </div>
      )}
      {p && (
        <div className="en-cost-spot" data-testid="energy-cost-spot">
          {spot ? (
            <p className="en-cost-spot-line" data-testid="energy-cost-spot-diff">
              Se spotovým tarifem by to {partial ? `${sinceLabel} ` : ''}vyšlo{' '}
              <b>{kc(shownSpot?.total, dig)}</b>
              {diff !== null &&
                // NBSP before the dash and after „o“: no line starts with „–“ or splits „o“ from the amount.
                (Math.abs(diff) < 0.5
                  ? '\u00a0– stejně jako teď'
                  : `\u00a0– o\u00a0${kc(Math.abs(diff), dig)} ${diff > 0 ? 'dráž' : 'levněji'}`)}
              {spot.coverage < 0.95 &&
                ` (spotové ceny jen pro ${fmt(spot.coverage * 100, 0)} % odběru)`}
            </p>
          ) : (
            <p className="en-cost-spot-line" data-testid="energy-cost-spot-missing">
              Srovnání se spotem: doplňte ve vazbách distribuci VT/NT (s poplatky a DPH).
            </p>
          )}
        </div>
      )}
      <details className="en-cost-more" data-testid="energy-cost-basis">
        <summary>Jak to počítáme</summary>
        <div className="en-cost-more-body">
          <p>
            Odběr ze sítě po hodinách × cena VT/NT podle HDO, plus stálé platby poměrně podle
            uplynulého času. Měří střídač, fakturační elektroměr může ukázat víc
            {s.correction !== 1 ? ` (použitá korekce ×${fmt(s.correction, 2)})` : ''}. Ceny podle
            aktuálního tarifu.
          </p>
          {p && (partial || (p.savings !== null && !p.savingsComplete)) && (
            <p data-testid="energy-cost-coverage">
              Statistiky hodinového odběru nebo spotřeby nesahají na začátek období
              {partial ? `; náklady se počítají až ${sinceLabel} a starší část chybí` : ''}. Pro
              starší období lze ve vazbách modulu Energie nastavit vazbu historie (kumulativní čítač
              kWh s dlouhou historií statistik); použije se jen pro dobu před první hodinou hlavní
              vazby.
            </p>
          )}
          <p>
            Úspora = energie, kterou pokryla FVE a baterie, oceněná cenou VT/NT dané hodiny; bez
            příjmu za přetoky.
          </p>
          {spot && (
            <p>
              Spot = energie + distribuce VT/NT ({kc(shownSpot?.parts[0], dig)}: hodinová cena +
              přirážka {fmt(s.spotMarkup, 2)} Kč/kWh, obojí s DPH, plus distribuce VT/NT) a stálé
              platby spotového produktu {kc(s.spotFixedMonthly)}/měs. (
              {kc(shownSpot?.parts[1], dig)}). Spot je jen srovnání, ne doporučení.
            </p>
          )}
        </div>
      </details>
    </section>
  );
}
