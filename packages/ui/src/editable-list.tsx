import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { flushSync } from 'react-dom';
import { Icon } from './icons.js';
import { dragOffsets, dropIndex, type RowBox } from './reorder.js';

const UNDO_MS = 10_000;
/** End of an item name that never separates from the icon button after it. */
const TAIL_CHARS = 3;
const compareNames = new Intl.Collator('cs', { numeric: true, sensitivity: 'base' }).compare;

/**
 * Nearest preceding open uid in the stored Home Assistant order, or `null` for the top.
 * A–Z and the completed group are views only, so undo must not take neighbours from them.
 */
function previousOpenUid(items: readonly EditableListItem[], uid: string): string | null {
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
  pointerId: number;
  startY: number;
  y: number;
  handle: HTMLElement;
  /** Set once the finger has travelled far enough; boxes are measured at that moment. */
  rows: { order: string[]; uids: (string | undefined)[]; boxes: RowBox[]; from: number } | null;
  scroller: HTMLElement | null;
  startScroll: number;
  frame: number;
};

/** What the rows render while one is held or its new place is being saved. */
type DragView = { uid: string; offsets: Map<string, number>; saving: boolean };

function scrollParent(node: HTMLElement): HTMLElement | null {
  for (let el = node.parentElement; el; el = el.parentElement) {
    const { overflowY } = getComputedStyle(el);
    if ((overflowY === 'auto' || overflowY === 'scroll') && el.scrollHeight > el.clientHeight)
      return el;
  }
  return null;
}

/** The fields used for display and mutations. Callers may supply additional row data. */
export interface EditableListItem {
  uid: string | null;
  summary: string;
  done: boolean;
}

/** Commands resolve with success and publish the resulting items through the parent. */
export interface EditableListHandlers {
  onAdd(summary: string): Promise<{ uid: string | null } | null>;
  onUpdate(uid: string, patch: { summary?: string; done?: boolean }): Promise<boolean>;
}

/** Omitted capabilities remove their mutation controls. */
export interface EditableListCapabilities {
  edit?: boolean;
  remove?(uid: string): Promise<boolean>;
  clear?(): Promise<boolean>;
  reorder?(uid: string, previousUid: string | null): Promise<boolean>;
}

interface EditableListProps<T extends EditableListItem> {
  items: readonly T[];
  handlers: EditableListHandlers;
  capabilities?: EditableListCapabilities;
  available?: boolean;
  busy?: boolean;
  highlight?: string | null;
  sortKey?: string;
  labels?: {
    addPlaceholder?: string;
    addLabel?: string;
    empty?: string;
    unavailable?: string;
    markDone?(name: string): string;
    doneGroup?(count: number): string;
    clearDone?: string;
    confirmClearDone?: string;
  };
  displayName?(item: T): string;
  renderMarks?(item: T): ReactNode;
  renderCell?(item: T): ReactNode;
  header?: ReactNode;
  usual?: ReactNode;
  footer?: ReactNode;
  showDone?: boolean;
  overflow?: {
    limit: number;
    label(hidden: number): string;
    testId?: string;
  };
}

function readSort(key?: string): SortMode {
  try {
    return key && localStorage.getItem(key) === 'az' ? 'az' : 'manual';
  } catch {
    return 'manual';
  }
}

/**
 * Editable checklist with inline mutations, undo and accessible manual ordering.
 * The parent supplies data, permissions, commands and any domain-specific row content.
 */
export function EditableList<T extends EditableListItem>({
  items,
  available = true,
  busy = false,
  capabilities,
  handlers,
  highlight,
  sortKey,
  labels,
  displayName,
  renderMarks,
  renderCell,
  header,
  usual,
  footer,
  showDone = true,
  overflow,
}: EditableListProps<T>) {
  const { edit: canEdit, remove: removeItem, reorder, clear } = capabilities ?? {};
  const canSort = canEdit || !!reorder;
  const [draft, setDraft] = useState('');
  const [sort, setSort] = useState<SortMode>(() => readSort(sortKey));
  const [editingRow, setEditRow] = useState<{ item: T; index: number } | null>(null);
  const editRow = canEdit ? editingRow : null;
  const [editText, setEditText] = useState('');
  const [rowError, setRowError] = useState<{ uid: string; text: string } | null>(null);
  const [undo, setUndo] = useState<{
    summary: string;
    previousUid: string | null;
    done: boolean;
  } | null>(null);
  const [doneOpen, setDoneOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [menuUid, setMenuUid] = useState<string | null>(null);
  const [live, setLive] = useState('');
  const focusAdd = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const moreId = useId();
  const moreItems = useRef<HTMLUListElement>(null);
  const [expanded, setExpanded] = useState(false);
  const pending = useRef(false);
  const [pendingAction, setPendingAction] = useState<'add' | 'mutation' | null>(null);
  const [actionError, setActionError] = useState(false);
  const addRef = useRef<HTMLInputElement>(null);
  const drag = useRef<DragSession | null>(null);
  const [dragView, setDragView] = useState<DragView | null>(null);
  const [heldRows, setHeldRows] = useState<{
    items: readonly T[];
    renderCell: typeof renderCell;
    header: ReactNode;
  } | null>(null);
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
    const node = Array.from(
      root.current?.querySelectorAll<HTMLElement>('[data-list-uid]') ?? [],
    ).find((row) => row.dataset.listUid === highlight);
    if (node && typeof node.scrollIntoView === 'function')
      node.scrollIntoView({ block: 'nearest' });
  }, [highlight]);

  useLayoutEffect(() => {
    if (expanded) moreItems.current?.scrollIntoView?.({ block: 'nearest' });
  }, [expanded]);

  const sortItems = (done: boolean) => {
    const rows = (heldRows?.items ?? items).filter(
      (item) => item.done === done && (!editRow || item.uid !== editRow.item.uid),
    );
    if (canSort && sort === 'az') {
      rows.sort((a, b) => compareNames(a.summary, b.summary));
    }
    if (canEdit && editRow?.item.done === done) rows.splice(editRow.index, 0, editRow.item);
    return rows;
  };
  const shownOpen = sortItems(false);
  const shownDone = showDone ? sortItems(true) : [];
  const visibleOpen = overflow ? shownOpen.slice(0, overflow.limit) : shownOpen;
  const hiddenCount = shownOpen.length - visibleOpen.length;
  const locked = busy || pendingAction !== null;

  useLayoutEffect(() => {
    if (!focusAdd.current || locked) return;
    focusAdd.current = false;
    addRef.current?.focus();
  }, [locked, draft]);

  const setMode = (mode: SortMode) => {
    setSort(mode);
    if (sortKey) {
      try {
        localStorage.setItem(sortKey, mode);
      } catch {
        /* Private mode or blocked storage: keep the in-memory choice. */
      }
    }
    setMenuUid(null);
  };

  const fail = (uid: string, text = 'Nepodařilo se uložit – zkusit znovu') =>
    setRowError({ uid, text });

  const mutate = async <R,>(
    action: 'add' | 'mutation',
    run: () => Promise<R>,
  ): Promise<R | null> => {
    if (busy || pending.current) return null;
    pending.current = true;
    setRowError(null);
    setActionError(false);
    setPendingAction(action);
    try {
      return await run();
    } catch {
      return null;
    } finally {
      pending.current = false;
      setPendingAction(null);
    }
  };

  const add = async () => {
    const summary = draft.trim();
    if (summary.length < 1 || summary.length > 120 || locked || dragView) return;
    const added = await mutate('add', () => handlers.onAdd(summary));
    if (!added) {
      setActionError(true);
      return;
    }
    focusAdd.current = true;
    setDraft('');
    setLive('Položka přidána');
  };

  const tick = async (item: T, doneValue: boolean) => {
    if (!item.uid) return;
    const uid = item.uid;
    const ok = await mutate('mutation', () => handlers.onUpdate(uid, { done: doneValue }));
    if (!ok) fail(uid);
  };

  const saveEdit = async (item: T) => {
    if (!item.uid || locked) return;
    const uid = item.uid;
    const summary = editText.trim();
    if (summary.length < 1 || summary.length > 120) {
      fail(uid, 'Název musí mít 1 až 120 znaků');
      return;
    }
    const ok = await mutate('mutation', () => handlers.onUpdate(uid, { summary }));
    if (!ok) {
      fail(uid);
      return;
    }
    setEditRow(null);
    setLive('Název uložen');
  };

  const remove = async (item: T) => {
    if (!item.uid || !removeItem) return;
    const uid = item.uid;
    const previousUid = previousOpenUid(items, uid);
    const ok = await mutate('mutation', () => removeItem(uid));
    if (!ok) {
      fail(uid);
      return;
    }
    window.clearTimeout(undoTimer.current);
    setUndo({ summary: item.summary, previousUid, done: item.done });
    undoTimer.current = window.setTimeout(() => setUndo(null), UNDO_MS);
  };

  const restore = async () => {
    if (!undo || locked) return;
    const restored = await mutate('mutation', async () => {
      const added = await handlers.onAdd(undo.summary);
      if (!added) return false;
      window.clearTimeout(undoTimer.current);
      setUndo(null);
      if (!added.uid) return true;
      if (undo.done) return handlers.onUpdate(added.uid, { done: true });
      return !reorder || reorder(added.uid, undo.previousUid);
    });
    if (!restored) setActionError(true);
    else setLive('Položka obnovena');
  };

  const moveBy = async (uid: string, delta: number) => {
    if (!reorder || locked || editRow || dragView) return;
    const index = shownOpen.findIndex((item) => item.uid === uid);
    const next = index + delta;
    if (index < 0 || next < 0 || next >= shownOpen.length) return;
    const previousUid =
      delta < 0 ? (shownOpen[next - 1]?.uid ?? null) : (shownOpen[next]?.uid ?? null);
    const ok = await mutate('mutation', () => reorder(uid, previousUid));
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
    if (
      sort !== 'manual' ||
      !reorder ||
      locked ||
      editRow ||
      drag.current ||
      dragView ||
      event.button > 0
    )
      return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      uid,
      pointerId: event.pointerId,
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
    const nodes = Array.from(list?.querySelectorAll<HTMLElement>(':scope > [data-list-key]') ?? []);
    const order = nodes.map((node) => node.dataset.listKey ?? '');
    const from = order.indexOf(session.uid);
    if (from < 0) return false;
    session.rows = {
      order,
      uids: nodes.map((node) => node.dataset.listUid),
      from,
      boxes: nodes.map((node) => {
        const { top, height } = node.getBoundingClientRect();
        return { top, height };
      }),
    };
    setHeldRows({ items, renderCell, header });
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
    if (!session || session.pointerId !== event.pointerId) return;
    session.y = event.clientY;
    if (!session.rows) {
      if (Math.abs(session.y - session.startY) < DRAG_START_PX || !startDrag(session)) return;
      session.frame = requestAnimationFrame(edgeScroll);
    }
    paintDrag(session);
  };

  /** The system took the gesture (call, back swipe): the row goes back, nothing is saved. */
  const onPointerCancel = (event: PointerEvent<HTMLButtonElement>) => {
    if (!drag.current || drag.current.pointerId !== event.pointerId) return;
    cancelAnimationFrame(drag.current.frame);
    drag.current = null;
    setDragView(null);
    setHeldRows(null);
  };

  const onPointerUp = async (event: PointerEvent<HTMLButtonElement>) => {
    const session = drag.current;
    if (!session || session.pointerId !== event.pointerId) return;
    drag.current = null;
    cancelAnimationFrame(session.frame);
    if (!reorder) {
      setDragView(null);
      setHeldRows(null);
      return;
    }
    session.y = event.clientY;
    if (!session.rows) {
      if (Math.abs(session.y - session.startY) < DRAG_START_PX) {
        setMenuUid((open) => (open === session.uid ? null : session.uid));
        return;
      }
      if (!startDrag(session)) return;
    }
    const to = paintDrag(session);
    const { order, uids, boxes, from } = session.rows!;
    if (to === null || to === from) {
      setDragView(null);
      setHeldRows(null);
      return;
    }
    // The row rests in its new place while Home Assistant saves, so it never jumps back first.
    const rest = dragOffsets(boxes, from, to, null);
    setDragView({
      uid: session.uid,
      saving: true,
      offsets: new Map(order.map((uid, index) => [uid, rest[index] ?? 0])),
    });
    const previousUid =
      uids
        .filter((_, index) => index !== from)
        .slice(0, to)
        .reverse()
        .find(Boolean) ?? null;
    const ok = await mutate('mutation', () => reorder(session.uid, previousUid));
    setDragView(null);
    setHeldRows(null);
    if (!ok) fail(session.uid);
    else setLive('Pořadí změněno');
  };

  if (!available) {
    return (
      <p className="hb-editable-list-note" role="status">
        {labels?.unavailable ?? 'Seznam teď není dostupný.'}
      </p>
    );
  }

  const row = (item: T, index: number, movable: boolean) => {
    const uid = item.uid ?? `${item.summary}-${index}`;
    const editing = canEdit && editRow?.item === item;
    const disabled = locked || dragView !== null;
    const cell = !editing && (heldRows ? heldRows.renderCell : renderCell)?.(item);
    const held = movable && dragView !== null && dragView.uid === item.uid;
    const shift = movable ? dragView?.offsets.get(uid) : undefined;
    return (
      <li
        key={uid}
        data-testid="editable-list-item"
        data-list-key={uid}
        data-list-uid={item.uid ?? undefined}
        data-done={item.done || undefined}
        data-new={(!!highlight && highlight === item.uid) || undefined}
        className={!!highlight && highlight === item.uid ? 'hb-editable-list-new' : undefined}
        data-held={held || undefined}
        style={
          shift === undefined ? undefined : ({ '--hb-list-shift': `${shift}px` } as CSSProperties)
        }
      >
        {movable && (reorder || held) && sort === 'manual' && item.uid && (
          <button
            type="button"
            className="hb-editable-list-handle"
            aria-label={`Posunout ${item.summary}`}
            disabled={locked || !!editRow}
            onKeyDown={(event) => onHandleKey(event, item.uid!)}
            onPointerDown={(event) => onPointerDown(event, item.uid!)}
            onPointerMove={onPointerMove}
            onPointerUp={(event) => void onPointerUp(event)}
            onPointerCancel={onPointerCancel}
            onLostPointerCapture={onPointerCancel}
            onClick={(event) => {
              // Enter, Space or a screen reader's activation: no pointer, so toggle here.
              if (event.detail === 0) setMenuUid((open) => (open === item.uid ? null : item.uid));
            }}
          >
            <Icon name="grip" size={18} />
          </button>
        )}
        <label className="hb-editable-list-check">
          <input
            type="checkbox"
            data-testid="editable-list-toggle"
            checked={item.done}
            disabled={disabled || !item.uid || editing}
            aria-label={
              item.done
                ? `Vrátit ${item.summary}`
                : (labels?.markDone?.(item.summary) ?? `Hotovo: ${item.summary}`)
            }
            onChange={() => void tick(item, !item.done)}
          />
        </label>
        {editing ? (
          <form
            className="hb-editable-list-edit"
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
              readOnly={locked}
              onChange={(event) => setEditText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  event.stopPropagation();
                  event.nativeEvent.stopImmediatePropagation();
                  if (!locked) setEditRow(null);
                }
              }}
            />
            <span className="hb-editable-list-edit-actions">
              <button type="submit" className="hb-editable-list-save" disabled={disabled}>
                Uložit
              </button>
              <button type="button" disabled={locked} onClick={() => setEditRow(null)}>
                Zrušit
              </button>
            </span>
          </form>
        ) : (
          <span className="hb-editable-list-text">
            <ListName
              summary={item.summary}
              display={displayName?.(item) ?? item.summary}
              disabled={disabled}
              onEdit={
                canEdit && item.uid
                  ? () => {
                      setMenuUid(null);
                      setRowError(null);
                      setEditRow({ item, index });
                      setEditText(item.summary);
                    }
                  : undefined
              }
            />
            {renderMarks?.(item)}
          </span>
        )}
        {cell}
        {!editing && removeItem && item.uid && (
          <button
            type="button"
            className="hb-editable-list-bin"
            aria-label={`Smazat ${item.summary}`}
            disabled={disabled}
            onClick={() => void remove(item)}
          >
            <Icon name="trash" size={18} />
          </button>
        )}
        {menuUid && menuUid === item.uid && movable && sort === 'manual' && reorder && (
          <span className="hb-editable-list-nudge">
            <button
              type="button"
              disabled={disabled || !!editRow}
              onClick={() => item.uid && void moveBy(item.uid, -1)}
            >
              Posunout nahoru
            </button>
            <button
              type="button"
              disabled={disabled || !!editRow}
              onClick={() => item.uid && void moveBy(item.uid, 1)}
            >
              Posunout dolů
            </button>
          </span>
        )}
        {rowError?.uid === item.uid && (
          <p className="hb-editable-list-error" role="alert">
            {rowError.text}
          </p>
        )}
      </li>
    );
  };

  return (
    <div className="hb-editable-list-edit-root" ref={root} aria-busy={locked || undefined}>
      <form
        className="hb-editable-list-add"
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
      >
        <input
          ref={addRef}
          value={draft}
          maxLength={120}
          placeholder={labels?.addPlaceholder ?? 'Přidat položku'}
          aria-label={labels?.addLabel ?? 'Přidat položku'}
          data-testid="editable-list-input"
          readOnly={pendingAction === 'add'}
          onChange={(event) => setDraft(event.target.value)}
        />
        <button type="submit" data-testid="editable-list-add" disabled={locked || !!dragView}>
          Přidat
        </button>
      </form>
      {canSort && (
        <div className="hb-editable-list-sort" role="group" aria-label="Řazení seznamu">
          <button
            type="button"
            disabled={locked || !!dragView || !!editRow}
            aria-pressed={sort === 'manual'}
            onClick={() => setMode('manual')}
          >
            Ručně
          </button>
          <button
            type="button"
            disabled={locked || !!dragView || !!editRow}
            aria-pressed={sort === 'az'}
            onClick={() => setMode('az')}
          >
            A–Z
          </button>
        </div>
      )}
      {undo && removeItem && (
        <p className="hb-editable-list-undo" role="status">
          Smazáno ·{' '}
          <button type="button" disabled={locked || !!dragView} onClick={() => void restore()}>
            Vrátit
          </button>
        </p>
      )}
      {actionError && (
        <p className="hb-editable-list-error" role="alert">
          Nepodařilo se uložit – zkusit znovu
        </p>
      )}
      {!shownOpen.length && !shownDone.length && (
        <p className="hb-editable-list-note">{labels?.empty ?? 'Seznam je prázdný.'}</p>
      )}
      {heldRows ? heldRows.header : header}
      <ul
        className="hb-editable-list-items"
        data-sorting={dragView ? (dragView.saving ? 'saving' : 'held') : undefined}
      >
        {visibleOpen.map((item, index) => row(item, index, true))}
      </ul>
      {overflow && hiddenCount > 0 && (
        <>
          <button
            type="button"
            className="hb-editable-list-more hb-btn"
            data-testid={overflow.testId}
            aria-expanded={expanded}
            aria-controls={moreId}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? 'Skrýt další položky' : overflow.label(hiddenCount)}
            <Icon name="chevron" size={18} />
          </button>
          <ul className="hb-editable-list-items" id={moreId} ref={moreItems} hidden={!expanded}>
            {expanded &&
              shownOpen
                .slice(visibleOpen.length)
                .map((item, index) => row(item, visibleOpen.length + index, false))}
          </ul>
        </>
      )}
      {usual}
      {footer}
      {shownDone.length > 0 && (
        <details
          className="hb-editable-list-done"
          open={doneOpen}
          onToggle={(event) => setDoneOpen((event.target as HTMLDetailsElement).open)}
        >
          <summary>
            {labels?.doneGroup?.(shownDone.length) ?? `Hotovo (${shownDone.length})`}
            <Icon name="chevron" size={18} />
          </summary>
          <ul className="hb-editable-list-items">
            {shownDone.map((item, index) => row(item, index, false))}
          </ul>
          {clear &&
            (confirmClear ? (
              <p className="hb-editable-list-confirm">
                {labels?.confirmClearDone ?? 'Opravdu vymazat hotové?'}{' '}
                <button
                  type="button"
                  disabled={locked || !!dragView}
                  onClick={async () => {
                    if (await mutate('mutation', clear)) setConfirmClear(false);
                    else setActionError(true);
                  }}
                >
                  Vymazat
                </button>{' '}
                <button type="button" onClick={() => setConfirmClear(false)}>
                  Zrušit
                </button>
              </p>
            ) : (
              <button
                type="button"
                className="hb-editable-list-clear"
                disabled={locked || !!dragView}
                onClick={() => setConfirmClear(true)}
              >
                {labels?.clearDone ?? 'Vymazat hotové'}
              </button>
            ))}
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
  onEdit?(): void;
}) {
  // The head may wrap anywhere, at a space first. Only the last few characters are held to the
  // icon button, so neither a long word nor a second icon can push the row out of the panel.
  const chars = Array.from(display);
  const head = chars.slice(0, -TAIL_CHARS).join('');
  const last = chars.slice(-TAIL_CHARS).join('');
  return (
    <span
      className="hb-editable-list-name"
      role={onEdit ? 'button' : undefined}
      tabIndex={onEdit ? (disabled ? -1 : 0) : undefined}
      aria-label={onEdit ? summary : undefined}
      aria-disabled={onEdit && disabled ? true : undefined}
      onClick={
        onEdit &&
        (() => {
          if (!disabled) onEdit();
        })
      }
      onKeyDown={
        onEdit &&
        ((event) => {
          if (disabled) return;
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onEdit();
          }
        })
      }
    >
      {head && <span className="hb-editable-list-head">{head}</span>}
      {last}
    </span>
  );
}
