export const moduleManifest = {
  id: 'energy',
  titleCs: 'Energie',
  icon: 'mdi:lightning-bolt',
  phase: 2,
} as const;

export const loadView = () => import('./views/EnergyView/index.js');

export * from './contract.js';
export * from './adapter.js';
export * from './signals.js';
export * from './appliances.js';
export * from './pvForecast.js';
export * from './pvWatch.js';
export * from './costs.js';
export * from './fixtures.js';
export * from './flow.js';
export * from './phases.js';
export * from './compare.js';
export * from './invoices.js';
export * from './invoicesDemo.js';
export * from './offersDemo.js';

export * from './settingsDemo.js';
export * from './settings.js';
