/** Panel registration of the Účtenky page (#296): receipt history, photos and warranties. */
export const moduleManifest = {
  id: 'receipts',
  titleCs: 'Účtenky',
  icon: 'mdi:receipt-text-outline',
  phase: 4,
} as const;

export const loadView = () => import('./ReceiptsView.js');
export { setReceiptsApiFactory } from './api.js';
export { createMockReceiptsApi } from './mock.js';
