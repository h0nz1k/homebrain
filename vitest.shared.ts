import { fileURLToPath } from 'node:url';

/**
 * Společné volby všech vitest projektů (projekty nedědí root `vitest.config.ts`).
 * Výchozích 5 s nestačí na přetíženém hostu (4 CPU, souběžné buildy): renderové testy
 * TodayView/WeatherView pak padají na timeout, ne na chybu. Ani 20 s nestačilo: v celé sadě trvá
 * první test souboru i dvacetkrát déle než samostatně. Čekání na prvek hlídá `vitest.setup.ts` (5 s).
 */
export const sharedSetupFiles = [fileURLToPath(new URL('./vitest.setup.ts', import.meta.url))];

export const sharedTestOptions = {
  testTimeout: 60000,
  hookTimeout: 60000,
  setupFiles: sharedSetupFiles,
};
