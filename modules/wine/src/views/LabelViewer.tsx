import { LabelViewer as SharedLabelViewer } from '@homebrain/catalogue-media';
import type { ComponentProps } from 'react';
import type { WineRecord } from '../domain/index.js';

/** Open the shared photo viewer with the wine panel's existing fallback and labels. */
export function LabelViewer({
  wine,
  ...props
}: Omit<ComponentProps<typeof SharedLabelViewer>, 'name' | 'allowBodyPortal'> & {
  wine: WineRecord;
}) {
  return <SharedLabelViewer {...props} name={wine.name} allowBodyPortal />;
}
