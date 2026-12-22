/** Panel registration for the standalone household coffee catalogue. */
export const moduleManifest = {
  id: 'coffee',
  titleCs: 'Káva',
  icon: 'mdi:coffee',
  phase: 3,
} as const;

export const loadView = () => import('./CoffeeView.js');
export { setCoffeeApiFactory } from './api.js';
export { createMockCoffeeApi } from './mock.js';
