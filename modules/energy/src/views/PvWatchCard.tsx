import type { PvWatch } from '../pvWatch.js';

/**
 * Compact „Hlídání výroby“ line under the flow hero.
 * Renders the backend sentences as-is. Hidden on the kiosk (signals only).
 * Does not offer a control and does not write to the inverter.
 */
export function PvWatchCard({ watch }: { watch: PvWatch }) {
  if (!watch.rules.length) return null;
  return (
    <section className="en-pvwatch" data-testid="pv-watch" aria-label="Hlídání výroby">
      <p className="en-lbl">Hlídání výroby</p>
      <ul>
        {watch.rules.map((rule) => (
          <li key={rule.id} data-state={rule.state} data-severity={rule.severity ?? undefined}>
            <b>{rule.title}</b>
            {rule.context ? <span> · {rule.context}</span> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
