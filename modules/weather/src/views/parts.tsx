import type { ReactNode } from 'react';

/** Shared formatting and card primitives of the Počasí view (cs-CZ). */
export const nf = (v: number | null | undefined, d = 1) =>
  v == null || !Number.isFinite(v)
    ? '—'
    : // normalise −0 (e.g. −0,3 rounded to 0 digits) so axes never show “-0°”
      (Number(v.toFixed(d)) === 0 ? 0 : v)
        .toLocaleString('cs-CZ', {
          minimumFractionDigits: d,
          maximumFractionDigits: d,
        })
        // cs-CZ ICU vrací spojovník; typograficky správné je znaménko minus (U+2212)
        .replace(/^-/, '−');
export const signed = (v: number, d = 1) =>
  `${v > 0 ? '+' : v < 0 ? '−' : '±'}${nf(Math.abs(v), d)}`;
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/\.$/, '');

/** Keep consistent section headings when forecast sections share one surface. */
export function Card({
  embedded = false,
  id,
  title,
  sub,
  right,
  className = '',
  children,
  testId,
}: {
  embedded?: boolean;
  id?: string;
  title: string;
  sub?: ReactNode;
  right?: ReactNode;
  className?: string;
  children: ReactNode;
  testId?: string;
}) {
  return (
    <section
      id={id}
      className={embedded ? className : `wx-card ${className}`}
      aria-label={title}
      data-testid={testId}
    >
      <header className="wx-ch">
        <div className="wx-ch-l">
          <h2 className="wx-ct">{title}</h2>
          {sub && <span className="wx-cs">{sub}</span>}
        </div>
        {right && <div className="wx-ch-r">{right}</div>}
      </header>
      {children}
    </section>
  );
}
export function Cell({
  label,
  value,
  unit,
  sub,
  testId,
  wide = false,
}: {
  label: string;
  value: string;
  unit?: string;
  sub?: ReactNode;
  testId?: string;
  /** Full-width row (optional extra reading that would otherwise orphan the grid). */
  wide?: boolean;
}) {
  return (
    <div className={wide ? 'wx-cell wx-cell--wide' : 'wx-cell'} data-testid={testId}>
      <span className="wx-lbl">{label}</span>
      <span className="wx-val">
        {value}
        {unit && value !== '—' && <small> {unit}</small>}
      </span>
      {sub && <span className="wx-sub">{sub}</span>}
    </div>
  );
}
