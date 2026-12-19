/**
 * Shared Czech vocabulary and content. Lifetime and announcements belong to the host.
 * Every severity has its own icon shape (WCAG 1.4.1): colour is never the only difference.
 */
import { Callout } from './callout.js';
import { Icon } from './icons.js';

export const tones = {
  info: { label: 'Informace', icon: 'info', tone: 'accent', kind: 'info' },
  ok: { label: 'V pořádku', icon: 'check', tone: 'ok', kind: 'success' },
  warn: { label: 'Upozornění', icon: 'alert', tone: 'warn', kind: 'warn' },
  crit: { label: 'Kritické', icon: 'critical', tone: 'crit', kind: 'error' },
} as const;

export type NotificationSeverity = keyof typeof tones;
export interface ToastAction {
  label: string;
  onAction: () => void;
}

export interface NotificationMessage {
  id?: string;
  dedupeKey?: string;
  severity: NotificationSeverity;
  title: string;
  description?: string;
  action?: ToastAction;
}

/** Include the action label in speech so a screen reader user knows it is available. */
export function announcement({ severity, title, description, action }: NotificationMessage) {
  return [tones[severity].label, title, description, action?.label].filter(Boolean).join('. ');
}

/** Visible severity stays next to the message, even when the icon cannot convey its tone. */
export function NotificationContent({
  placement,
  preview,
  id,
  severity,
  title,
  description,
  action,
}: NotificationMessage & { placement: 'toast' | 'banner' | 'inline'; preview?: boolean }) {
  const { label, icon } = tones[severity];
  const heading = (
    <>
      <b className="hb-notice-label">{label}</b> · {title}
    </>
  );
  const button = action && (
    <button
      type="button"
      className={placement === 'toast' ? 'hb-toast-action' : 'hb-save-retry'}
      disabled={preview}
      onClick={action.onAction}
    >
      {action.label}
    </button>
  );
  if (placement === 'banner') {
    return (
      <Callout
        id={id}
        regionLabel={label + ' · ' + title}
        tone={severity === 'crit' ? 'critical' : severity}
        icon={icon}
        title={heading}
        action={button}
      >
        {description}
      </Callout>
    );
  }
  const toast = placement === 'toast';
  return (
    <>
      <span className={toast ? 'hb-toast-icon' : 'hb-inline-icon'}>
        <Icon name={icon} size={16} />
      </span>
      <span className={toast ? 'hb-toast-body' : 'hb-inline-body'}>
        <span className="hb-toast-msg">{heading}</span>
        {description && <span className="hb-toast-desc">{description}</span>}
      </span>
      {button}
    </>
  );
}
