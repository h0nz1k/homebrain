/**
 * Full-screen overlay for a receipt photo or barcode (#296). Portals into the themed shell
 * (`[data-theme]`), never `document.body`. Phone Back closes it via `useBackClosable`.
 * It does not load data and does not guess a barcode format.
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
  useLayoutEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  return (
    <>
      <span ref={anchor} hidden />
      {open &&
        host &&
        createPortal(
          <div className="rc-overlay" role="dialog" aria-modal="true" aria-label={title}>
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
