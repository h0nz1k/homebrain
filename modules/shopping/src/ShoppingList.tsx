import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { flushSync } from 'react-dom';
import { Icon, Sheet } from '@homebrain/ui';
import { UsualChips, type FrequentItem } from '@homebrain/module-family';
import type { ListItem } from './api.js';
import {
  compareCs,
  items as itemsLabel,
  keepUnits,
  readListSort,
  writeListSort,
} from './format.js';
import { MarksButton } from './MarksButton.js';
import { dragOffsets, dropIndex, type RowBox } from './reorder.js';

const UNDO_MS = 10_000;
/** End of an item name that never separates from the icon button after it. */
const TAIL_CHARS = 3;

/**
 * Nearest preceding open uid in the stored Home Assistant order, or `null` for the top.
 * A–Z and the Koupeno group are views only, so undo must not take neighbours from them.
 */
function previousOpenUid(items: ListItem[], uid: string): string | null {
  const index = items.findIndex((item) => item.uid === uid);
  for (let i = index - 1; i >= 0; i -= 1) {
    const item = items[i];
    if (item && !item.done && item.uid) return item.uid;
  }
  return null;
}

type SortMode = 'manual' | 'az';

/** Finger travel below this is a tap on the handle (opens the up/down menu), not a drag. */
const DRAG_START_PX = 6;
/** Distance from the scroller's edge where a held row starts scrolling the list. */
const EDGE_PX = 44;
const EDGE_STEP = 8;

type DragSession = {
  uid: string;
  startY: number;
  y: number;
  handle: HTMLElement;
  /** Set once the finger has travelled far enough; boxes are measured at that moment. */
  rows: { order: string[]; boxes: RowBox[]; from: number } | null;
  scroller: HTMLElement | null;
  startScroll: number;
  frame: number;
};

/** What the rows render while one is held or its new place is being saved. */
type DragView = { uid: string; offsets: Map<string, number>; to: number; saving: boolean };

function scrollParent(node: HTMLElement): HTMLElement | null {
  for (let el = node.parentElement; el; el = el.parentElement) {
    const { overflowY } = getComputedStyle(el);
    if ((overflowY === 'auto' || overflowY === 'scroll') && el.scrollHeight > el.clientHeight)
      return el;
  }
  return null;
}

type Handlers = {
  onAdd(summary: string): Promise<ListItem | null>;
  onUpdate(uid: string, patch: { summary?: string; done?: boolean }): Promise<boolean>;
  onRemove(uid: string): Promise<boolean>;
  onClearDone(): Promise<boolean>;
  onMove(uid: string, previousUid: string | null): Promise<boolean>;
};

/**
 * „Nákupní seznam“ of the Nákupy page (#291, #302): a sticky panel on wide screens, a
 * bottom sheet on phones. The same body adds, ticks, renames, deletes with undo, and
 * reorders. Manual order is the Home Assistant list; A–Z is a view only.
 *
 * Where it ends: it never talks to Rodina's family/shopping commands, and a refresh of
 * the page must not overwrite a row being edited.
 */
function ListBody({
  items,
  available,
  canMove,
  handlers,
  highlight,
}: {
  items: ListItem[];
  available: boolean;
  canMove: boolean;
  handlers: Handlers;
  highlight: string | null;
}) {
  const [draft, setDraft] = useState('');
  const [sort, setSort] = useState<SortMode>(readListSort);
  const [editUid, setEditUid] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [rowError, setRowError] = useState<{ uid: string; text: string } | null>(null);
  const [undo, setUndo] = useState<{
    summary: string;
    previousUid: string | null;
    done: boolean;
    diet: ListItem['diet'];
  } | null>(null);
  const [doneOpen, setDoneOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [menuUid, setMenuUid] = useState<string | null>(null);
  const [live, setLive] = useState('');
  const addRef = useRef<HTMLInputElement>(null);
  const drag = useRef<DragSession | null>(null);
  const [dragView, setDragView] = useState<DragView | null>(null);
  const undoTimer = useRef<number>(0);

  useEffect(
    () => () => {
      window.clearTimeout(undoTimer.current);
      if (drag.current) cancelAnimationFrame(drag.current.frame);
    },
    [],
  );
  useEffect(() => {
    if (!highlight) return;
    const node = document.querySelector(`[data-list-uid="${highlight.replace(/"/g, '')}"]`);
    if (node && typeof node.scrollIntoView === 'function')
      node.scrollIntoView({ block: 'nearest' });
  }, [highlight]);

  const open = items.filter((item) => !item.done);
  const done = items.filter((item) => item.done);
  const shownOpen = useMemo(
    () => (sort === 'az' ? [...open].sort((a, b) => compareCs(a.summary, b.summary)) : open),
    [open, sort],
  );
  const shownDone = useMemo(
    () => (sort === 'az' ? [...done].sort((a, b) => compareCs(a.summary, b.summary)) : done),
    [done, sort],
  );

  const setMode = (mode: SortMode) => {
    setSort(mode);
    writeListSort(mode);
    setMenuUid(null);
  };

  const fail = (uid: string, text = 'Nepodařilo se uložit – zkusit znovu') =>
    setRowError({ uid, text });

  const add = async () => {
    const summary = draft.trim();
    if (summary.length < 1 || summary.length > 120) return;
    const added = await handlers.onAdd(summary);
    if (!added) return;
    setDraft('');
    addRef.current?.focus();
  };

  const tick = async (item: ListItem, doneValue: boolean) => {
    if (!item.uid) return;
    setBusyUid(item.uid);
    setRowError(null);
    const ok = await handlers.onUpdate(item.uid, { done: doneValue });
    setBusyUid(null);
    if (!ok) fail(item.uid);
  };

  const saveEdit = async (item: ListItem) => {
    if (!item.uid) return;
    const summary = editText.trim();
    if (summary.length < 1 || summary.length > 120) {
      fail(item.uid, 'Název musí mít 1 až 120 znaků');
      return;
    }
    setBusyUid(item.uid);
    const ok = await handlers.onUpdate(item.uid, { summary });
    setBusyUid(null);
    if (!ok) {
      setEditText(item.summary);
      fail(item.uid);
      return;
    }
    setEditUid(null);
  };

  const remove = async (item: ListItem) => {
    if (!item.uid) return;
    const previousUid = previousOpenUid(items, item.uid);
    setBusyUid(item.uid);
    const ok = await handlers.onRemove(item.uid);
    setBusyUid(null);
    if (!ok) {
      fail(item.uid);
      return;
    }
    window.clearTimeout(undoTimer.current);
    setUndo({ summary: item.summary, previousUid, done: item.done, diet: item.diet });
    undoTimer.current = window.setTimeout(() => setUndo(null), UNDO_MS);
  };

  const restore = async () => {
    if (!undo) return;
    const added = await handlers.onAdd(undo.summary);
    if (added?.uid) {
      await handlers.onMove(added.uid, undo.previousUid);
      if (undo.done) await handlers.onUpdate(added.uid, { done: true });
    }
    setUndo(null);
  };

  const moveBy = async (uid: string, delta: number) => {
    const index = shownOpen.findIndex((item) => item.uid === uid);
    const next = index + delta;
    if (index < 0 || next < 0 || next >= shownOpen.length) return;
    const previousUid =
      delta < 0 ? (shownOpen[next - 1]?.uid ?? null) : (shownOpen[next]?.uid ?? null);
    setBusyUid(uid);
    const ok = await handlers.onMove(uid, previousUid);
    setBusyUid(null);
    if (!ok) fail(uid);
    else setLive(delta < 0 ? 'Posunuto nahoru' : 'Posunuto dolů');
  };

  const onHandleKey = (event: KeyboardEvent, uid: string) => {
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      void moveBy(uid, -1);
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      void moveBy(uid, 1);
    }
  };

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>, uid: string) => {
    if (sort !== 'manual' || !canMove || drag.current || dragView || event.button > 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      uid,
      startY: event.clientY,
      y: event.clientY,
      handle: event.currentTarget,
      rows: null,
      scroller: null,
      startScroll: 0,
      frame: 0,
    };
  };

  /** Measures the open rows once; the menu is closed first because it changes row height. */
  const startDrag = (session: DragSession) => {
    flushSync(() => setMenuUid(null));
    const list = session.handle.closest('ul');
    const nodes = Array.from(list?.querySelectorAll<HTMLElement>('[data-list-uid]') ?? []);
    const order = nodes.map((node) => node.dataset.listUid ?? '');
    const from = order.indexOf(session.uid);
    if (from < 0) return false;
    session.rows = {
      order,
      from,
      boxes: nodes.map((node) => {
        const { top, height } = node.getBoundingClientRect();
        return { top, height };
      }),
    };
    session.scroller = scrollParent(session.handle);
    session.startScroll = session.scroller?.scrollTop ?? 0;
    return true;
  };

  const paintDrag = (session: DragSession): number | null => {
    if (!session.rows) return null;
    const { order, boxes, from } = session.rows;
    const scrolled = (session.scroller?.scrollTop ?? 0) - session.startScroll;
    const travel = session.y - session.startY + scrolled;
    const to = dropIndex(boxes, from, travel);
    const offsets = dragOffsets(boxes, from, to, travel);
    setDragView({
      uid: session.uid,
      to,
      saving: false,
      offsets: new Map(order.map((uid, index) => [uid, offsets[index] ?? 0])),
    });
    return to;
  };

  /** Keeps scrolling while the finger rests near an edge, where no move events arrive. */
  const edgeScroll = () => {
    const session = drag.current;
    if (!session?.rows) return;
    if (session.scroller) {
      const box = session.scroller.getBoundingClientRect();
      const before = session.scroller.scrollTop;
      if (session.y < box.top + EDGE_PX) session.scroller.scrollTop -= EDGE_STEP;
      else if (session.y > box.bottom - EDGE_PX) session.scroller.scrollTop += EDGE_STEP;
      if (session.scroller.scrollTop !== before) paintDrag(session);
    }
    session.frame = requestAnimationFrame(edgeScroll);
  };

  const onPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const session = drag.current;
    if (!session) return;
    session.y = event.clientY;
    if (!session.rows) {
      if (Math.abs(session.y - session.startY) < DRAG_START_PX || !startDrag(session)) return;
      session.frame = requestAnimationFrame(edgeScroll);
    }
    paintDrag(session);
  };

  /** The system took the gesture (call, back swipe): the row goes back, nothing is saved. */
  const onPointerCancel = () => {
    if (!drag.current) return;
    cancelAnimationFrame(drag.current.frame);
    drag.current = null;
    setDragView(null);
  };

  const onPointerUp = async (event: PointerEvent<HTMLButtonElement>) => {
    const session = drag.current;
    drag.current = null;
    if (!session) return;
    cancelAnimationFrame(session.frame);
    session.y = event.clientY;
    if (!session.rows) {
      if (Math.abs(session.y - session.startY) < DRAG_START_PX) {
        setMenuUid((open) => (open === session.uid ? null : session.uid));
        return;
      }
      if (!startDrag(session)) return;
    }
    const to = paintDrag(session);
    const { order, boxes, from } = session.rows!;
    if (to === null || to === from) {
      setDragView(null);
      return;
    }
    // The row rests in its new place while Home Assistant saves, so it never jumps back first.
    const rest = dragOffsets(boxes, from, to, null);
    setDragView({
      uid: session.uid,
      to,
      saving: true,
      offsets: new Map(order.map((uid, index) => [uid, rest[index] ?? 0])),
    });
    const previousUid = order.filter((uid) => uid !== session.uid)[to - 1] ?? null;
    setBusyUid(session.uid);
    const ok = await handlers.onMove(session.uid, previousUid);
    setBusyUid(null);
    setDragView(null);
    if (!ok) fail(session.uid);
    else setLive('Pořadí změněno');
  };

  if (!available) {
    return (
      <p className="sp-list-note" role="status">
        Nákupní seznam teď není dostupný. Akce fungují dál, přidávat půjde, až bude seznam zpět.
      </p>
    );
  }

  const row = (item: ListItem, index: number, _group: ListItem[], movable: boolean) => {
    const uid = item.uid ?? `${item.summary}-${index}`;
    const editing = editUid === item.uid;
    const disabled = busyUid === item.uid;
    const held = movable && dragView !== null && dragView.uid === item.uid;
    const shift = movable && item.uid ? dragView?.offsets.get(item.uid) : undefined;
    return (
      <li
        key={uid}
        data-list-uid={item.uid ?? undefined}
        data-new={highlight === item.uid || undefined}
        className={highlight === item.uid ? 'sp-list-new' : undefined}
        data-held={held || undefined}
        style={shift === undefined ? undefined : ({ '--sp-shift': `${shift}px` } as CSSProperties)}
      >
        {movable && canMove && sort === 'manual' && item.uid && (
          <button
            type="button"
            className="sp-list-handle"
            aria-label={`Posunout ${item.summary}`}
            disabled={disabled}
            onKeyDown={(event) => onHandleKey(event, item.uid!)}
            onPointerDown={(event) => onPointerDown(event, item.uid!)}
            onPointerMove={onPointerMove}
            onPointerUp={(event) => void onPointerUp(event)}
            onPointerCancel={onPointerCancel}
            onClick={(event) => {
              // Enter, Space or a screen reader's activation: no pointer, so toggle here.
              if (event.detail === 0) setMenuUid((open) => (open === item.uid ? null : item.uid));
            }}
          >
            <Icon name="grip" size={18} />
          </button>
        )}
        <label className="sp-list-check">
          <input
            type="checkbox"
            checked={item.done}
            disabled={disabled}
            aria-label={item.done ? `Vrátit ${item.summary}` : `Koupeno: ${item.summary}`}
            onChange={() => void tick(item, !item.done)}
          />
        </label>
        {editing ? (
          <form
            className="sp-list-edit"
            onSubmit={(event) => {
              event.preventDefault();
              void saveEdit(item);
            }}
          >
            <input
              value={editText}
              maxLength={120}
              aria-label="Upravit položku"
              autoFocus
              onChange={(event) => setEditText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  event.stopPropagation();
                  event.nativeEvent.stopImmediatePropagation();
                  setEditUid(null);
                }
              }}
            />
            <span className="sp-list-edit-actions">
              <button type="submit" className="sp-list-save" disabled={disabled}>
                Uložit
              </button>
              <button type="button" onClick={() => setEditUid(null)}>
                Zrušit
              </button>
            </span>
          </form>
        ) : (
          <span className="sp-list-text">
            <ListName
              summary={item.summary}
              display={keepUnits(item.summary)}
              disabled={disabled}
              onEdit={() => {
                if (!item.uid) return;
                setEditUid(item.uid);
                setEditText(item.summary);
              }}
            />
            <MarksButton name={item.summary} diet={item.diet} />
          </span>
        )}
        {!editing && (
          <button
            type="button"
            className="sp-list-bin"
            aria-label={`Smazat ${item.summary}`}
            disabled={disabled}
            onClick={() => void remove(item)}
          >
            <Icon name="trash" size={18} />
          </button>
        )}
        {menuUid === item.uid && movable && sort === 'manual' && canMove && (
          <span className="sp-list-nudge">
            <button type="button" onClick={() => item.uid && void moveBy(item.uid, -1)}>
              Posunout nahoru
            </button>
            <button type="button" onClick={() => item.uid && void moveBy(item.uid, 1)}>
              Posunout dolů
            </button>
          </span>
        )}
        {rowError?.uid === item.uid && (
          <p className="sp-list-error" role="alert">
            {rowError.text}
          </p>
        )}
      </li>
    );
  };

  return (
    <div className="sp-list-edit-root">
      <form
        className="sp-list-add"
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
      >
        <input
          ref={addRef}
          value={draft}
          maxLength={120}
          placeholder="Přidat položku"
          aria-label="Přidat položku"
          onChange={(event) => setDraft(event.target.value)}
        />
        <button type="submit">Přidat</button>
      </form>
      <div className="sp-list-sort" role="group" aria-label="Řazení seznamu">
        <button type="button" aria-pressed={sort === 'manual'} onClick={() => setMode('manual')}>
          Ručně
        </button>
        <button type="button" aria-pressed={sort === 'az'} onClick={() => setMode('az')}>
          A–Z
        </button>
      </div>
      {undo && (
        <p className="sp-list-undo" role="status">
          Smazáno ·{' '}
          <button type="button" onClick={() => void restore()}>
            Vrátit
          </button>
        </p>
      )}
      {!shownOpen.length && !shownDone.length && (
        <p className="sp-list-note">Seznam je prázdný. Přidej něco z akcí.</p>
      )}
      <ul
        className="sp-list-items"
        data-sorting={dragView ? (dragView.saving ? 'saving' : 'held') : undefined}
      >
        {shownOpen.map((item, index) => row(item, index, shownOpen, true))}
      </ul>
      {shownDone.length > 0 && (
        <details
          className="sp-list-done"
          open={doneOpen}
          onToggle={(event) => setDoneOpen((event.target as HTMLDetailsElement).open)}
        >
          <summary>
            Koupeno ({shownDone.length})
            <Icon name="chevron" size={18} />
          </summary>
          <ul className="sp-list-items">
            {shownDone.map((item, index) => row(item, index, shownDone, false))}
          </ul>
          {confirmClear ? (
            <p className="sp-list-confirm">
              Opravdu vymazat koupené?{' '}
              <button
                type="button"
                onClick={() => {
                  void handlers.onClearDone().then((ok) => ok && setConfirmClear(false));
                }}
              >
                Vymazat
              </button>{' '}
              <button type="button" onClick={() => setConfirmClear(false)}>
                Zrušit
              </button>
            </p>
          ) : (
            <button type="button" className="sp-list-clear" onClick={() => setConfirmClear(true)}>
              Vymazat koupené
            </button>
          )}
        </details>
      )}
      <p className="hb-sr-only" aria-live="polite">
        {live}
      </p>
    </div>
  );
}

/**
 * Tappable item name that starts inline edit. Marks and their sheet sit beside it, so a
 * click on Zavřít or Enter on the icon button cannot bubble into edit. The end of the
 * name is kept apart from the wrapping head so it wraps together with the icon button (styles.ts).
 */
function ListName({
  summary,
  display,
  disabled,
  onEdit,
}: {
  summary: string;
  display: string;
  disabled: boolean;
  onEdit(): void;
}) {
  // The head may wrap anywhere, at a space first. Only the last few characters are held to the
  // icon button, so neither a long word nor a second icon can push the row out of the panel.
  const chars = Array.from(display);
  const head = chars.slice(0, -TAIL_CHARS).join('');
  const last = chars.slice(-TAIL_CHARS).join('');
  return (
    <span
      className="sp-list-name"
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-label={summary}
      aria-disabled={disabled || undefined}
      onClick={() => {
        if (!disabled) onEdit();
      }}
      onKeyDown={(event) => {
        if (disabled) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onEdit();
        }
      }}
    >
      {head && <span className="sp-list-head">{head}</span>}
      {last}
    </span>
  );
}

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
  handlers: Handlers;
}) {
  const [open, setOpen] = useState(false);
  const openCount = available ? items.filter((item) => !item.done).length : 0;
  const usual =
    available && onAddUsual ? <UsualChips items={frequent} busy={busy} onAdd={onAddUsual} /> : null;
  const body = (
    <ListBody
      items={items}
      available={available}
      canMove={canMove}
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
        <div className="sp-panel-body">
          {body}
          {usual}
        </div>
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
            {usual}
          </div>
        </Sheet>
      )}
    </>
  );
}
