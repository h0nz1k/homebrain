import { useState } from 'react';
import { DietSymbols, Icon, Sheet } from '@homebrain/ui';
import { UsualChips, type FrequentItem } from '@homebrain/module-family';
import type { ListItem } from './api.js';
import { items as itemsLabel, keepUnits } from './format.js';

/**
 * „Nákupní seznam“ of the Nákupy page (#291): a sticky panel on wide screens, a fixed bottom
 * bar with a sheet on phones and tablets. Item texts come from the configured HA list; the
 * diet symbols are read from the item text by the backend.
 *
 * Where it ends: read-only view of the list plus what this page added; ticking items off
 * stays in Rodina.
 */
function ListBody({ items, available }: { items: ListItem[]; available: boolean }) {
  if (!available) {
    return (
      <p className="sp-list-note" role="status">
        Nákupní seznam teď není dostupný. Akce fungují dál, přidávat půjde, až bude seznam zpět.
      </p>
    );
  }
  if (!items.length) {
    return <p className="sp-list-note">Seznam je prázdný. Přidej něco z akcí.</p>;
  }
  return (
    <ul className="sp-list-items">
      {items.map((item, index) => (
        <li key={item.uid ?? `${item.summary}-${index}`}>
          <span className="sp-list-dot" aria-hidden="true" />
          <span className="sp-list-text">
            <span>{keepUnits(item.summary)}</span>
            <DietSymbols diet={item.diet} look="pills" />
          </span>
        </li>
      ))}
    </ul>
  );
}

function subline(items: ListItem[], available: boolean): string {
  if (!available) return 'nedostupný';
  if (!items.length) return 'prázdný';
  return items
    .slice(-3)
    .reverse()
    .map((item) => item.summary)
    .join(', ');
}

export function ShoppingList({
  items,
  available,
  frequent = [],
  busy = false,
  onAddUsual,
}: {
  items: ListItem[];
  available: boolean;
  frequent?: FrequentItem[];
  busy?: boolean;
  onAddUsual?(name: string): void;
}) {
  const [open, setOpen] = useState(false);
  const count = available ? items.length : 0;
  const usual =
    available && onAddUsual ? <UsualChips items={frequent} busy={busy} onAdd={onAddUsual} /> : null;
  return (
    <>
      <aside className="sp-panel" aria-labelledby="sp-panel-title" data-testid="sp-panel">
        <h2 id="sp-panel-title">
          <Icon name="basket" size={20} />
          Nákupní seznam
          {available && <span className="sp-panel-count">{itemsLabel(items.length)}</span>}
        </h2>
        <ListBody items={items} available={available} />
        {usual}
      </aside>
      <button
        type="button"
        className="sp-bar"
        data-testid="sp-bar"
        aria-haspopup="dialog"
        aria-label={`Nákupní seznam, ${available ? itemsLabel(items.length) : 'nedostupný'}`}
        onClick={() => setOpen(true)}
      >
        <Icon name="basket" size={22} />
        <span className="sp-bar-text">
          <strong>Nákupní seznam</strong>
          <span>{subline(items, available)}</span>
        </span>
        {available && <span className="sp-bar-count">{count}</span>}
        <Icon name="chevron" size={20} />
      </button>
      {open && (
        <Sheet
          title="Nákupní seznam"
          onClose={() => setOpen(false)}
          closeLabel="Zavřít seznam"
          appearance="raised"
          dismissOnScrim
          data-testid="sp-sheet"
        >
          <div data-autofocus tabIndex={-1} className="sp-sheet-body">
            {available && <p className="sp-panel-count">{itemsLabel(items.length)}</p>}
            <ListBody items={items} available={available} />
            {usual}
          </div>
        </Sheet>
      )}
    </>
  );
}
