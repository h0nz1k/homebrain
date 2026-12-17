import { useCallback, useEffect, useRef, useState } from 'react';
import { Notification } from './notification.js';

/** Stav inline ukládání formuláře: „Ukládám…“ → „Uloženo ✓“ (nebo chyba s „Zkusit znovu“). */
export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

const saveSeverity = { saving: 'info', saved: 'ok', error: 'crit' } as const;

export interface SaveStateProps {
  status: SaveStatus;
  announce?: boolean;
  onRetry?: () => void;
  savingLabel?: string;
  savedLabel?: string;
  errorLabel?: string;
  className?: string;
}

/** Form-owned feedback. Only the shared host announces status changes. */
export function SaveState({
  status,
  announce,
  onRetry,
  savingLabel = 'Ukládám…',
  savedLabel = 'Uloženo',
  errorLabel = 'Nepodařilo se uložit',
  className = '',
}: SaveStateProps) {
  return (
    <span className={`hb-save ${className}`} data-status={status} data-testid="hb-save-state">
      {status !== 'idle' && (
        <Notification
          placement="inline"
          announce={announce}
          severity={saveSeverity[status]}
          title={{ saving: savingLabel, saved: savedLabel, error: errorLabel }[status]}
          action={
            status === 'error' && onRetry ? { label: 'zkusit znovu', onAction: onRetry } : undefined
          }
        />
      )}
    </span>
  );
}

/**
 * Řídí `SaveState`: `run(fn)` přepne na „Ukládám…“, po úspěchu na „Uloženo“ (po `savedMs`
 * zpět na idle), při chybě na „error“ a chybu znovu vyhodí.
 */
export function useSaveState(savedMs = 2000) {
  const [status, setStatus] = useState<SaveStatus>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => clear, []);
  const run = useCallback(
    async <T,>(fn: () => Promise<T>): Promise<T> => {
      clear();
      setStatus('saving');
      try {
        const result = await fn();
        setStatus('saved');
        timer.current = setTimeout(() => setStatus('idle'), savedMs);
        return result;
      } catch (error) {
        setStatus('error');
        throw error;
      }
    },
    [savedMs],
  );
  const reset = useCallback(() => {
    clear();
    setStatus('idle');
  }, []);
  return { status, run, reset };
}
