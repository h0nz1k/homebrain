/**
 * „Obvyklé“ chips (#292): goods bought most often, one tap adds the name to the list.
 *
 * Shared by the Family shopping card and the Nákupy list panel. Hidden when `items` is empty.
 * No day counts, no interval hint. On a phone at most three chip rows, then „Zobrazit další“.
 *
 * Where it ends: it only renders and reports the chosen name; adding and undo stay with the
 * caller (Family `shopping/add`, Nákupy `list/add` + `list/undo`).
 */
import { useEffect, useId, useRef, useState } from 'react';
import { Icon } from '@homebrain/ui';

export interface FrequentItem {
  key: string;
  name: string;
  times: number;
  product_ids: number[];
}

const ROW = 44;
const GAP = 8;
const MAX_ROWS = 3;
const COLLAPSED = MAX_ROWS * ROW + (MAX_ROWS - 1) * GAP;

export const usualChipStyles = `
.hb-usual { min-width: 0; }
.hb-usual h3.hb-usual-h { margin: 20px 0 8px; color: var(--hb-t2); font-size: var(--hb-type-caption, 13px); font-weight: 600; }
.hb-usual-chips { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: ${GAP}px; }
.hb-usual-chips[data-collapsed] { max-height: ${COLLAPSED}px; overflow: hidden; }
.hb-usual-chips li { max-width: 100%; }
.hb-usual-chip { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; min-height: ${ROW}px; padding: 0 14px; border: 0; border-radius: var(--hb-radius-pill, 999px); background: color-mix(in srgb, var(--hb-t1) 6%, transparent); color: var(--hb-t1); font: inherit; font-size: var(--hb-font-body, 14px); font-weight: 500; cursor: pointer; }
.hb-usual-chip .hb-svg-icon { flex: none; color: var(--hb-ac); }
.hb-usual-chip-t { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hb-usual-chip:hover:not(:disabled) { background: color-mix(in srgb, var(--hb-t1) 11%, transparent); }
.hb-usual-chip:focus-visible { outline: 2px solid var(--hb-ac); outline-offset: 2px; }
.hb-usual-chip:disabled { opacity: .5; cursor: default; }
.hb-usual-more { display: inline-flex; align-items: center; min-height: ${ROW}px; margin-top: 8px; padding: 0; border: 0; border-radius: var(--hb-radius-pill, 999px); background: none; color: var(--hb-ac); font: inherit; font-weight: 600; cursor: pointer; }
.hb-usual-more:focus-visible { outline: 2px solid var(--hb-ac); outline-offset: 2px; }
`;

export function UsualChips({
  items,
  busy,
  onAdd,
}: {
  items: FrequentItem[];
  busy: boolean;
  onAdd(name: string): void;
}) {
  const heading = useId();
  const list = useRef<HTMLUListElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflow, setOverflow] = useState(false);

  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const check = () => setOverflow(el.scrollHeight > COLLAPSED + 1);
    check();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(check);
    observer?.observe(el);
    return () => observer?.disconnect();
  }, [items, expanded]);

  if (!items.length) return null;
  const collapsed = overflow && !expanded;
  return (
    <div className="hb-usual">
      <style>{usualChipStyles}</style>
      <h3 id={heading} className="hb-usual-h">
        Obvyklé
      </h3>
      <ul
        ref={list}
        className="hb-usual-chips"
        aria-labelledby={heading}
        data-testid="shop-usual"
        data-collapsed={collapsed || undefined}
      >
        {items.map((item) => (
          <li key={item.key} data-testid="shop-usual-chip">
            <button
              type="button"
              className="hb-usual-chip"
              disabled={busy}
              aria-label={`Přidat na seznam: ${item.name}`}
              onClick={() => onAdd(item.name)}
            >
              <Icon name="plus" size={14} />
              <span className="hb-usual-chip-t">{item.name}</span>
            </button>
          </li>
        ))}
      </ul>
      {overflow && (
        <button
          type="button"
          className="hb-usual-more"
          data-testid="shop-usual-more"
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? 'Skrýt další' : 'Zobrazit další'}
        </button>
      )}
    </div>
  );
}
