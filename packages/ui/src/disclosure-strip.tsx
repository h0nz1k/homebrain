import type { ReactNode } from 'react';
import { Icon } from './icons.js';

/** Style the disclosure button and chevron, leaving the surrounding card and slot content to the caller. */
export function disclosureStripStyles(
  button = '.hb-disclosure-strip',
  chevron = '.hb-disclosure-chevron',
  focusButton = button,
) {
  return `
${button}{box-sizing:border-box;display:flex;align-items:center;gap:var(--hb-strip-gap,var(--hb-sp-3));width:100%;min-width:0;min-height:48px;margin:0;padding:var(--hb-strip-padding,8px var(--hb-sp-4) 8px var(--hb-sp-3));border:0;border-radius:inherit;background:none;color:var(--hb-t1);font:inherit;text-align:left;cursor:pointer;transition:background .15s}
${button}:hover{background:color-mix(in srgb,var(--hb-ac) 7%,transparent)}
${focusButton}:focus-visible{outline:2px solid var(--hb-ac);outline-offset:-2px}
${chevron}{flex:none;color:var(--hb-t2);transform:rotate(90deg);transition:transform .2s ease}
${button}[aria-expanded=true] ${chevron}{transform:rotate(-90deg)}
@media (prefers-reduced-motion:reduce){${chevron}{transition:none}}
`;
}

/** One full-width disclosure button. The caller supplies inert slots and controls expansion and details. */
export function DisclosureStrip({
  icon,
  title,
  readings,
  status,
  accessory,
  expanded,
  controls,
  onToggle,
  label,
  className = 'hb-disclosure-strip',
  chevronClassName = 'hb-disclosure-chevron',
  testId,
}: {
  icon: ReactNode;
  title: ReactNode;
  readings?: ReactNode;
  status?: ReactNode;
  accessory?: ReactNode;
  expanded: boolean;
  controls: string;
  onToggle: () => void;
  label?: string;
  className?: string;
  chevronClassName?: string;
  testId?: string;
}) {
  return (
    <button
      type="button"
      className={className}
      data-testid={testId}
      aria-expanded={expanded}
      aria-controls={controls}
      aria-label={label}
      onClick={onToggle}
    >
      {icon}
      {title}
      {readings}
      {status}
      {accessory}
      <Icon name="chevron" size={20} className={chevronClassName} />
    </button>
  );
}
