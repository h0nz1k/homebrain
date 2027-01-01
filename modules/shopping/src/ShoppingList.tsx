import { useState } from 'react';
import { EditableList, Icon, Sheet, type EditableListHandlers } from '@homebrain/ui';
import { UsualChips, shoppingListLabels, type FrequentItem } from '@homebrain/module-family';
import type { ListItem } from './api.js';
import { items as itemsLabel, keepUnits } from './format.js';
import { MarksButton } from './MarksButton.js';

function subline(items: ListItem[], available: boolean): string {
  if (!available) return 'nedostupný';
  const open = items.filter((item) => !item.done);
  if (!open.length) return 'prázdný';
  return open
    .slice(-3)
    .reverse()
    .map((item) => item.summary)
    .join(', ');
}

/** Shopping surface around the shared list; owns the sticky panel and mobile sheet. */
export function ShoppingList({
  items,
  available,
  canMove = false,
  frequent = [],
  busy = false,
  highlight = null,
  onAddUsual,
  handlers,
}: {
  items: ListItem[];
  available: boolean;
  canMove?: boolean;
  frequent?: FrequentItem[];
  busy?: boolean;
  highlight?: string | null;
  onAddUsual?(name: string): void;
  handlers: EditableListHandlers & {
    onRemove(uid: string): Promise<boolean>;
    onClearDone(): Promise<boolean>;
    onMove(uid: string, previousUid: string | null): Promise<boolean>;
  };
}) {
  const [open, setOpen] = useState(false);
  const openCount = available ? items.filter((item) => !item.done).length : 0;
  const usual =
    available && onAddUsual ? <UsualChips items={frequent} busy={busy} onAdd={onAddUsual} /> : null;
  const body = (
    <EditableList
      items={items}
      available={available}
      busy={busy}
      capabilities={{
        edit: true,
        remove: handlers.onRemove,
        reorder: canMove ? handlers.onMove : undefined,
        clear: handlers.onClearDone,
      }}
      sortKey="homebrain.shopping.listSort"
      labels={{
        ...shoppingListLabels,
        empty: 'Seznam je prázdný. Přidej něco z akcí.',
        unavailable:
          'Nákupní seznam teď není dostupný. Akce fungují dál, přidávat půjde, až bude seznam zpět.',
      }}
      displayName={(item) => keepUnits(item.summary)}
      renderMarks={(item) => <MarksButton name={item.summary} diet={item.diet} />}
      usual={usual}
      handlers={handlers}
      highlight={highlight}
    />
  );
  return (
    <>
      <aside className="sp-panel" aria-labelledby="sp-panel-title" data-testid="sp-panel">
        <h2 id="sp-panel-title">
          <Icon name="basket" size={20} />
          Nákupní seznam
          {available && <span className="sp-panel-count">{itemsLabel(openCount)}</span>}
        </h2>
        <div className="sp-panel-body">{body}</div>
      </aside>
      <button
        type="button"
        className="sp-bar"
        data-testid="sp-bar"
        aria-haspopup="dialog"
        aria-label={`Nákupní seznam, ${available ? itemsLabel(openCount) : 'nedostupný'}`}
        onClick={() => setOpen(true)}
      >
        <Icon name="basket" size={22} />
        <span className="sp-bar-text">
          <strong>Nákupní seznam</strong>
          <span>{subline(items, available)}</span>
        </span>
        {available && <span className="sp-bar-count">{openCount}</span>}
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
            {available && <p className="sp-panel-count">{itemsLabel(openCount)}</p>}
            {body}
          </div>
        </Sheet>
      )}
    </>
  );
}
