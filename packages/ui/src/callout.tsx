import type { ReactNode } from 'react';
import { Icon, type IconName } from './icons.js';

const defaultIcon = { info: 'info', ok: 'check', warn: 'alert', critical: 'critical' } as const;

/**
 * In-flow surface for a note or named persistent region. Does not announce or auto-dismiss.
 * The default icon follows the tone and differs by shape: critical never reuses the warning triangle.
 */
export function Callout({
  id,
  regionLabel,
  tone = 'info',
  title,
  children,
  action,
  icon,
}: {
  id?: string;
  regionLabel?: string;
  tone?: 'info' | 'ok' | 'warn' | 'critical';
  title?: ReactNode;
  children: ReactNode;
  action?: ReactNode;
  icon?: IconName;
}) {
  return (
    <div
      className="hb-callout"
      id={id}
      data-tone={tone === 'critical' ? 'crit' : tone === 'info' ? 'accent' : tone}
      role={regionLabel ? 'region' : 'note'}
      aria-label={regionLabel}
    >
      <span className="hb-callout-icon">
        <Icon name={icon ?? defaultIcon[tone]} size={20} />
      </span>
      <div className="hb-callout-body">
        {title && <strong>{title}</strong>}
        {children != null && <span>{children}</span>}
        {action && <div className="hb-callout-action">{action}</div>}
      </div>
    </div>
  );
}
