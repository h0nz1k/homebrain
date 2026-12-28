/** Panel registration of the Nákupy page (#291): offers from leaflets and the shopping list. */
export const moduleManifest = {
  id: 'shopping',
  titleCs: 'Nákupy',
  icon: 'mdi:basket-outline',
  phase: 4,
} as const;

export const loadView = () => import('./ShoppingView.js');
export { setShoppingApiFactory } from './api.js';
export { createMockShoppingApi } from './mock.js';
