import type { Spec } from '../types';
import { controlSpecs } from './controls';
import { disclosureStripSpecs } from './disclosure-strip';
import { deviceSpecs } from './devices';
import { dietSpecs } from './diet';
import { editableListSpecs } from './editable-list';
import { feedbackSpecs } from './feedback';
import { liveSpecs } from './live';
import { ratingSpecs } from './rating';
import { rowSpecs } from './rows';
import { settingsSpecs } from './settings';
import { signalSpecs } from './signals';
import { stateSpecs } from './states';
import { surfaceSpecs } from './surfaces';

/** Pořadí sekcí v katalogu (navigace i stránka). */
export const specs: Spec[] = [
  ...settingsSpecs,
  ...surfaceSpecs,
  ...rowSpecs,
  ...editableListSpecs,
  ...disclosureStripSpecs,
  ...stateSpecs,
  ...signalSpecs,
  ...feedbackSpecs,
  ...controlSpecs,
  ...ratingSpecs,
  ...dietSpecs,
  ...liveSpecs,
  ...deviceSpecs,
];
