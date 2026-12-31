/**
 * Icons the Účtenky page needs and `@homebrain/ui` does not have yet (camera, gallery,
 * shield, receipt, expand, filter). Same 24 px grid and 1.75 stroke as the shared `Icon`;
 * everything else (close, plus, trash, more, edit, chevron …) comes from `@homebrain/ui`.
 * Decorative only: always `aria-hidden`.
 */
import type { ReactElement } from 'react';

const PATHS = {
  camera: (
    <>
      <path d="M4 8.5h3.5L9 6h6l1.5 2.5H20V19H4z" />
      <circle cx="12" cy="13.3" r="3.3" />
    </>
  ),
  image: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="2.5" />
      <path d="m4.5 16.5 4.5-4.5 4 4 2.5-2.5 4 3.5" />
      <circle cx="15.5" cy="9.3" r="1.2" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3.5 5 6v5.5c0 4.3 2.9 7.4 7 9 4.1-1.6 7-4.7 7-9V6z" />
      <path d="m9 11.8 2.2 2.2 4-4.2" />
    </>
  ),
  receipt: (
    <>
      <path d="M6.5 3.5h11v17l-2.75-1.75L12 20.5l-2.75-1.75L6.5 20.5z" />
      <path d="M9.5 8.5h5M9.5 12h5" />
    </>
  ),
  expand: <path d="M14 4.5h5.5V10M10 19.5H4.5V14M19 5l-6 6M5 19l6-6" />,
  filter: <path d="M4 7h16M7 12h10M10 17h4" />,
} satisfies Record<string, ReactElement>;

export type RcIconName = keyof typeof PATHS;

export function RcIcon({ name, size = 20 }: { name: RcIconName; size?: number }) {
  return (
    <svg
      className="hb-svg-icon"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}
