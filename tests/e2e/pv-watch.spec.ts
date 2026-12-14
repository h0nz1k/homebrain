import { mkdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';

/**
 * Hlídání výroby on the Energie page. One project sets both viewports itself.
 * Synthetic dev scenes only (`?pvwatch=`). Screenshots stay in test-results.
 */
const OUT = 'test-results/pv-watch';
const SCENES = ['ok', 'no_production', 'string_dead'] as const;

test('Energie: karta hlídání výroby ve dne, při tichu a při mrtvém řetězci', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'viewport se nastavuje v testu');
  test.setTimeout(180_000);
  mkdirSync(OUT, { recursive: true });
  for (const width of [360, 1280] as const) {
    await page.setViewportSize({ width, height: width === 360 ? 800 : 900 });
    for (const theme of ['light', 'dark'] as const) {
      for (const scene of SCENES) {
        await page.goto(`/homebrain-energie?theme=${theme}&pvwatch=${scene}`);
        const card = page.getByTestId('pv-watch');
        await expect(card).toBeVisible();
        await expect(card).toContainText('Hlídání výroby');
        if (scene === 'ok') await expect(card).toContainText('✓ vyrábí');
        if (scene === 'ok' || scene === 'no_production') {
          await expect(card).toContainText('✓ řetězce bez výpadku');
        }
        if (scene === 'no_production') await expect(card).toContainText('FVE nevyrábí od 9:40');
        if (scene === 'string_dead') await expect(card).toContainText('Řetězec 2 nevyrábí');
        await expect(card).toContainText('✓ střídač OK');
        await expect(card).not.toContainText('oba řetězce vyrábí');
        await expect(card).not.toContainText('normální provoz');
        await card.screenshot({
          path: `${OUT}/${scene}-${width}-${theme}.png`,
          animations: 'disabled',
        });
      }
    }
  }
});
