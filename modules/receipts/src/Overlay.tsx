/**
 * Full-screen overlay for a receipt photo or barcode (#296). Portals into the themed shell
 * (`[data-theme]`), never `document.body`. Phone Back closes it via `useBackClosable`.
 * It may open above a Sheet: it takes Escape and Tab first (window capture), so Escape closes
 * only the overlay and focus stays inside it. It does not load data or guess a barcode format.
 */
import { useBackClosable } from '@homebrain/ha-client';
import { Icon } from '@homebrain/ui';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export function Overlay({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useBackClosable(onClose, open);
  const anchor = useRef<HTMLSpanElement>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    setHost(anchor.current?.closest<HTMLElement>('[data-theme]') ?? null);
  }, [open]);
  const box = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useLayoutEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);
  useLayoutEffect(() => {
    if (!open || !host) return;
    const before = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>('button')?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        closeRef.current();
      }
      if (event.key !== 'Tab' || !box.current) return;
      event.stopPropagation();
      const items = Array.from(
        box.current.querySelectorAll<HTMLElement>('button:not([disabled]), [tabindex="0"]'),
      );
      if (!items.length) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const inside = box.current.contains(document.activeElement);
      if (event.shiftKey && (!inside || document.activeElement === first)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (!inside || document.activeElement === last)) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      before?.focus?.();
    };
  }, [open, host]);
  return (
    <>
      <span ref={anchor} hidden />
      {open &&
        host &&
        createPortal(
          <div ref={box} className="rc-overlay" role="dialog" aria-modal="true" aria-label={title}>
            <div className="rc-overlay-bar">
              <button type="button" className="rc-icon-btn" onClick={onClose} aria-label="Zavřít">
                <Icon name="close" size={22} />
              </button>
              <h2>{title}</h2>
            </div>
            <div className="rc-overlay-body">{children}</div>
          </div>,
          host,
        )}
    </>
  );
}
