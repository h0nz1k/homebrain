import { useRef, useSyncExternalStore } from 'react';
import type { CSSProperties } from 'react';
import {
  announcement,
  NotificationContent,
  tones,
  type NotificationMessage,
  type NotificationSeverity,
  type ToastAction,
} from './notification-content.js';
export type {
  NotificationMessage,
  NotificationSeverity,
  ToastAction,
} from './notification-content.js';

/**
 * Jednotný systém oznámení HomeBrainu (toast / snackbar).
 *
 * - `toast.success|error|info|undo(...)` lze volat odkudkoli (i mimo React) – fronta žije
 *   v modulovém úložišti a vykresluje ji jediný `<Toaster />`, který montuje shell.
 * - Max. 3 viditelná oznámení, nejstarší se při čtvrtém zavře.
 * - Stejné `id` nahradí existující oznámení (např. opakované „Hodnocení uloženo“).
 * - Automatické zavření: 4 s (chyby a „Vrátit“ 6 s), pauza při najetí myší / fokusu.
 * - Oznámení se čtou čtečkám přes trvale přítomné live regiony: běžná `polite`, chyby
 *   `assertive`. Regiony záměrně nemají role status/alert – stránka (a testy modulů) tak
 *   nemají navíc prázdné `alert` prvky.
 */
export type ToastKind = 'success' | 'error' | 'info' | 'undo' | 'warn';
const severityOf = {
  success: 'ok',
  error: 'crit',
  undo: 'info',
  info: 'info',
  warn: 'warn',
} as const;
export type ToastCloseReason = 'action' | 'expired' | 'dismissed' | 'evicted' | 'replaced';

export interface ToastOptions {
  dedupeKey?: string;
  /** Called once when the action window ends, before any exit animation finishes. */
  onClose?: (reason: ToastCloseReason) => void;
  /** Stejné id nahradí existující oznámení místo přidání dalšího. */
  id?: string;
  description?: string;
  /** Doba v ms do automatického zavření; 0 = nezavírat automaticky. */
  duration?: number;
  action?: ToastAction;
}

export interface ToastRecord extends Pick<ToastOptions, 'dedupeKey' | 'onClose'> {
  id: string;
  kind: ToastKind;
  message: string;
  description?: string;
  action?: ToastAction;
  duration: number;
  /** Zvyšuje se při nahrazení stejným id – restartuje ukazatel průběhu. */
  version: number;
  state: 'open' | 'closing';
  paused: boolean;
}

export interface ToastSnapshot {
  toasts: readonly ToastRecord[];
  polite: { text: string; n: number };
  assertive: { text: string; n: number };
}

export const TOAST_MAX_VISIBLE = 3;
export const TOAST_DURATION_MS = 4000;
export const TOAST_LONG_DURATION_MS = 6000;
/** Délka výstupní animace; po ní se oznámení odstraní z DOM. */
export const TOAST_EXIT_MS = 200;

interface Timer {
  handle: ReturnType<typeof setTimeout> | null;
  remaining: number;
  startedAt: number;
}

function defaultDuration(kind: ToastKind): number {
  return kind === 'error' || kind === 'undo' ? TOAST_LONG_DURATION_MS : TOAST_DURATION_MS;
}

/** One queue per host. Only toast records have a lifetime, in-flow notices only use announce. */
export function createToastStore() {
  let snapshot: ToastSnapshot = {
    toasts: [],
    polite: { text: '', n: 0 },
    assertive: { text: '', n: 0 },
  };
  const listeners = new Set<() => void>();
  const timers = new Map<string, Timer>();
  const exits = new Map<string, ReturnType<typeof setTimeout>>();
  let seq = 0;

  const emit = (next: Partial<ToastSnapshot>) => {
    snapshot = { ...snapshot, ...next };
    listeners.forEach((listener) => listener());
  };
  // Serialize both live regions. React may batch a burst of writes into a single render.
  const pending = new Map<string, { severity: NotificationSeverity; text: string }>();
  let currentKey: string | undefined;
  let speaking: ReturnType<typeof setTimeout> | undefined;
  function publish() {
    speaking = undefined;
    currentKey = undefined;
    const entry = pending.entries().next().value;
    if (!entry) return;
    const [key, { severity, text }] = entry;
    currentKey = key;
    pending.delete(key);
    const channel = severity === 'crit' ? 'assertive' : 'polite';
    speaking = setTimeout(publish, 500);
    emit({ [channel]: { text, n: snapshot[channel].n + 1 } });
  }
  function announce(key: string, severity: NotificationSeverity, text: string) {
    const channel = severity === 'crit' ? 'assertive' : 'polite';
    if (currentKey === key && snapshot[channel].text === text) return;
    const message = { severity, text };
    pending.set(key, message);
    if (!speaking) publish();
    return () => {
      if (pending.get(key) === message) pending.delete(key);
    };
  }
  const patch = (id: string, change: Partial<ToastRecord>) =>
    emit({ toasts: snapshot.toasts.map((t) => (t.id === id ? { ...t, ...change } : t)) });

  const clearTimer = (id: string) => {
    const timer = timers.get(id);
    if (timer?.handle) clearTimeout(timer.handle);
    timers.delete(id);
  };
  const arm = (id: string, ms: number, paused = false) => {
    clearTimer(id);
    if (ms <= 0) return;
    timers.set(id, {
      handle: paused ? null : setTimeout(() => dismiss(id, 'expired'), ms),
      remaining: ms,
      startedAt: Date.now(),
    });
  };

  function dismiss(id?: string, reason: ToastCloseReason = 'dismissed') {
    const targets = snapshot.toasts.filter(
      (t) => t.state === 'open' && (id === undefined || t.id === id),
    );
    if (!targets.length) return;
    const instant =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    for (const t of targets) {
      pending.delete(t.dedupeKey ?? t.id);
      clearTimer(t.id);
      if (instant) continue;
      exits.set(
        t.id,
        setTimeout(() => {
          exits.delete(t.id);
          emit({ toasts: snapshot.toasts.filter((x) => x.id !== t.id) });
        }, TOAST_EXIT_MS),
      );
    }
    const ids = new Set(targets.map((t) => t.id));
    emit({
      toasts: instant
        ? snapshot.toasts.filter((t) => !ids.has(t.id))
        : snapshot.toasts.map((t) =>
            ids.has(t.id) ? { ...t, state: 'closing' as const, paused: false } : t,
          ),
    });
    for (const target of targets) target.onClose?.(reason);
  }

  function show(kind: ToastKind, message: string, options: ToastOptions = {}): string {
    const { dedupeKey, onClose } = options;
    const existing =
      snapshot.toasts.find((t) => t.id === options.id) ??
      snapshot.toasts.find((t) => dedupeKey !== undefined && t.dedupeKey === dedupeKey);
    let id = existing?.id ?? options.id;
    while (!id || (!existing && snapshot.toasts.some((t) => t.id === id))) id = `t${++seq}`;
    const duration = options.duration ?? defaultDuration(kind);
    const exit = exits.get(id);
    if (exit) {
      clearTimeout(exit);
      exits.delete(id);
    }
    const paused = !!existing?.paused && duration > 0;
    let activated = false;
    const action = options.action && {
      label: options.action.label,
      onAction() {
        const current = () =>
          snapshot.toasts.some((t) => t.action === action && t.state === 'open');
        if (activated || !current()) return;
        activated = true;
        // Undo handlers must run before close observers (deferred writes), and may replace this id.
        try {
          options.action?.onAction();
        } finally {
          if (current()) dismiss(id, 'action');
        }
      },
    };
    const record: ToastRecord = {
      id,
      kind,
      message,
      ...(options.description !== undefined && { description: options.description }),
      action,
      dedupeKey,
      onClose: onClose && ((reason) => onClose(activated ? 'action' : reason)),
      duration,
      version: (existing?.version ?? 0) + 1,
      state: 'open',
      paused,
    };
    const toasts = existing
      ? snapshot.toasts.map((t) => (t.id === id ? record : t))
      : [...snapshot.toasts, record];
    if (existing) pending.delete(existing.dedupeKey ?? id);
    arm(id, duration, paused);
    emit({ toasts });
    const severity = severityOf[kind];
    announce(
      dedupeKey ?? id,
      severity,
      announcement({ severity, title: message, description: options.description, action }),
    );
    if (existing?.state === 'open') existing.onClose?.('replaced');
    const open = snapshot.toasts.filter((t) => t.state === 'open');
    if (open.length > TOAST_MAX_VISIBLE)
      open.slice(0, open.length - TOAST_MAX_VISIBLE).forEach((t) => dismiss(t.id, 'evicted'));
    return id;
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,
    show,
    announce,
    dismiss: (id?: string) => dismiss(id),
    /** Pozastaví odpočet (hover / fokus). */
    pause(id: string) {
      const timer = timers.get(id);
      const t = snapshot.toasts.find((x) => x.id === id);
      if (!timer?.handle || !t || t.paused) return;
      clearTimeout(timer.handle);
      timers.set(id, {
        handle: null,
        remaining: Math.max(0, timer.remaining - (Date.now() - timer.startedAt)),
        startedAt: 0,
      });
      patch(id, { paused: true });
    },
    resume(id: string) {
      const timer = timers.get(id);
      const t = snapshot.toasts.find((x) => x.id === id);
      if (!timer || timer.handle || !t?.paused) return;
      arm(id, Math.max(400, timer.remaining));
      patch(id, { paused: false });
    },
    /** Pro testy: okamžitě vše vyčistí. */
    reset() {
      timers.forEach((t) => t.handle && clearTimeout(t.handle));
      exits.forEach((handle) => clearTimeout(handle));
      clearTimeout(speaking);
      speaking = undefined;
      currentKey = undefined;
      pending.clear();
      timers.clear();
      exits.clear();
      emit({ toasts: [], polite: { text: '', n: 0 }, assertive: { text: '', n: 0 } });
    },
  };
}

export type ToastStore = ReturnType<typeof createToastStore>;

/** Sdílená fronta celého panelu (modul `@homebrain/ui` je v bundlu jen jednou). */
export const toastStore: ToastStore = createToastStore();

type ToastFn = ((message: string, options?: ToastOptions) => string) & {
  success: (message: string, options?: ToastOptions) => string;
  error: (message: string, options?: ToastOptions) => string;
  info: (message: string, options?: ToastOptions) => string;
  /** Oznámení s akcí „Vrátit“ a ukazatelem zbývajícího času. */
  undo: (
    message: string,
    onUndo: () => void,
    options?: Omit<ToastOptions, 'action'> & { actionLabel?: string },
  ) => string;
  dismiss: (id?: string) => void;
};

function bindToast(store: ToastStore): ToastFn {
  const fn = ((message: string, options?: ToastOptions) =>
    store.show('info', message, options)) as ToastFn;
  fn.success = (message, options) => store.show('success', message, options);
  fn.error = (message, options) => store.show('error', message, options);
  fn.info = (message, options) => store.show('info', message, options);
  fn.undo = (message, onUndo, options = {}) => {
    const { actionLabel = 'Vrátit', ...rest } = options;
    return store.show('undo', message, {
      ...rest,
      action: { label: actionLabel, onAction: onUndo },
    });
  };
  fn.dismiss = (id) => store.dismiss(id);
  return fn;
}

export const toast: ToastFn = bindToast(toastStore);

/** Imperative results only. Undo runs solely on activation. Use onClose for expiry or dismissal. */
export const notify = {
  show(message: NotificationMessage & ToastOptions & { placement: 'toast' }) {
    return toastStore.show(tones[message.severity].kind, message.title, message);
  },
  undo: toast.undo,
  dismiss: toast.dismiss,
};

/** Hook varianta pro komponenty; vrací stejné API jako `toast`. */
export function useToast(): ToastFn {
  return toast;
}

export interface ToastCardProps {
  kind: ToastKind;
  message: string;
  description?: string;
  action?: ToastAction;
  /** Ms – délka ukazatele průběhu u `undo`. */
  duration?: number;
  version?: number;
  paused?: boolean;
  closing?: boolean;
  /** Statický náhled v katalogu (bez animací, průběh zastavený v polovině). */
  preview?: boolean;
  onDismiss?: () => void;
  onPause?: () => void;
  onResume?: () => void;
}

/** Vizuál jednoho oznámení – používá ho `<Toaster />` i katalog. */
export function ToastCard({
  kind,
  message,
  description,
  action,
  duration = TOAST_LONG_DURATION_MS,
  version,
  paused,
  closing,
  preview,
  onDismiss,
  onPause,
  onResume,
}: ToastCardProps) {
  const holds = useRef(new Set<string>());
  function hold(reason: string, active: boolean) {
    if (active) holds.current.add(reason);
    else holds.current.delete(reason);
    if (holds.current.size) onPause?.();
    else onResume?.();
  }
  const severity = severityOf[kind];
  return (
    <div
      className="hb-toast"
      data-kind={kind}
      data-tone={tones[severity].tone}
      inert={closing}
      data-state={closing ? 'closing' : 'open'}
      data-paused={paused || undefined}
      data-preview={preview || undefined}
      data-desc={description ? '' : undefined}
      data-testid="hb-toast"
      onMouseEnter={() => hold('mouse', true)}
      onMouseLeave={() => hold('mouse', false)}
      onTouchStart={() => hold('touch', true)}
      onTouchEnd={() => hold('touch', false)}
      onTouchCancel={() => hold('touch', false)}
      onFocus={() => hold('focus', true)}
      onBlur={() => hold('focus', false)}
      style={{ '--hb-toast-d': `${duration}ms` } as CSSProperties}
    >
      <NotificationContent
        placement="toast"
        preview={preview}
        severity={severity}
        title={message}
        description={description}
        action={action}
      />
      <button
        type="button"
        className="hb-toast-close"
        disabled={preview}
        aria-label="Zavřít oznámení"
        onClick={onDismiss}
      >
        <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false">
          <path d="M7 7l10 10M17 7L7 17" />
        </svg>
      </button>
      {kind === 'undo' && duration > 0 && (
        <span className="hb-toast-track" aria-hidden="true">
          <span key={version} className="hb-toast-progress" />
        </span>
      )}
    </div>
  );
}

/** Jediné místo vykreslení oznámení; montuje ho shell (a testy modulů). */
export function Toaster({ store = toastStore }: { store?: ToastStore }) {
  const snap = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  return (
    <div className="hb-toaster">
      {snap.toasts.length > 0 && (
        <section className="hb-toast-stack" aria-label="Oznámení">
          <ol>
            {snap.toasts.map((t) => (
              <li key={t.id}>
                <ToastCard
                  kind={t.kind}
                  version={t.version}
                  message={t.message}
                  {...(t.description !== undefined && { description: t.description })}
                  {...(t.action && { action: t.action })}
                  duration={t.duration}
                  paused={t.paused}
                  closing={t.state === 'closing'}
                  onDismiss={() => store.dismiss(t.id)}
                  onPause={() => store.pause(t.id)}
                  onResume={() => store.resume(t.id)}
                />
              </li>
            ))}
          </ol>
        </section>
      )}
      <div className="hb-sr-only" data-hb-live="polite" aria-live="polite" aria-atomic="true">
        {snap.polite.text && <span key={snap.polite.n}>{snap.polite.text}</span>}
      </div>
      <div className="hb-sr-only" data-hb-live="assertive" aria-live="assertive" aria-atomic="true">
        {snap.assertive.text && <span key={snap.assertive.n}>{snap.assertive.text}</span>}
      </div>
    </div>
  );
}
