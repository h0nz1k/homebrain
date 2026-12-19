/** In-flow feedback is controlled by its owner. Only announcements go through the toast host. */
import { useEffect, useId, useRef } from 'react';
import {
  announcement,
  NotificationContent,
  tones,
  type NotificationMessage,
  type NotificationSeverity,
} from './notification-content.js';
import { toastStore } from './toast.js';

type NoticeProps = NotificationMessage & {
  /** Static previews opt out. Set true for a banner mounted in response to a new fault. */
  announce?: boolean;
};

/** Inline updates and changed banners share the shell's single pair of live regions. */
export function Notification(props: NoticeProps & { placement: 'inline' | 'banner' }) {
  const { placement, severity, dedupeKey, announce } = props;
  const generated = useId();
  const id = props.id ?? generated;
  const text = announcement(props);
  const previous = useRef<string | undefined>(undefined);
  useEffect(() => {
    const changed = previous.current !== undefined && previous.current !== text;
    previous.current = text;
    if (!(announce ?? (placement === 'inline' || changed))) return;
    return toastStore.announce(dedupeKey ?? id, severity, text);
  }, [announce, placement, id, dedupeKey, severity, text]);
  if (placement === 'banner') return <NotificationContent {...props} id={id} />;
  return (
    <span id={id} className="hb-inline" data-tone={tones[severity].tone}>
      <NotificationContent {...props} />
    </span>
  );
}

/** A named region that stays until the caller removes the underlying condition. */
export function Banner(props: NoticeProps) {
  return <Notification {...props} placement="banner" />;
}

/** Use the same id and severity as FieldMessage on its related input. */
export function fieldMessageProps(id: string, severity: NotificationSeverity) {
  return { 'aria-invalid': severity === 'crit', 'aria-describedby': id };
}

/** A field's description or validation error. Does not own the value or move focus. */
export function FieldMessage(props: NoticeProps & { id: string }) {
  return <Notification {...props} placement="inline" />;
}
