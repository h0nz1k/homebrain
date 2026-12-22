import { expect, test, type Page } from '@playwright/test';

// Infrastruktura: cloud backup location (Google Drive) on the full dev-mock page (`?server=cloud-*`).
// A cold dev server compiles the module on the first visit.
const READY = { timeout: 30_000 };
const NB = '\xa0';

async function open(page: Page, scenario: string) {
  await page.goto(`/homebrain-server?server=${scenario}`);
  await expect(page.getByTestId('server-hero')).toBeVisible(READY);
}

async function noSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

/** Every text line of the element, to tell a wrapped label from a one-line one. */
const lineCount = (page: Page, selector: string) =>
  page.locator(selector).evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return new Set(Array.from(range.getClientRects(), (rect) => Math.round(rect.top))).size;
  });

test.describe('Infrastruktura – cloudové zálohy', () => {
  test('název modulu je v liště na jednom řádku a adresa zůstala', async ({ page }) => {
    await open(page, 'cloud-ok');
    await expect(page).toHaveURL(/\/homebrain-server\?/);
    const title = page.locator('.hb-topbar-title');
    await expect(title).toHaveText('Infrastruktura');
    await expect(title).toBeVisible();
    expect(await lineCount(page, '.hb-topbar-title')).toBe(1);
    // Not clipped: the whole word fits in its box.
    expect(await title.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    await expect(page.getByRole('heading', { level: 1, name: 'Infrastruktura' })).toHaveCount(1);
    await noSidewaysScroll(page);
  });

  test('ok: karta za NAS a před tiskárnou, fakta, stav i odkaz', async ({ page }) => {
    await open(page, 'cloud-ok');
    const section = page.getByTestId('server-cloud-section');
    await expect(section).toBeVisible();
    await expect(page.getByTestId('server-headline')).toHaveText('V pořádku');
    await expect(section.getByTestId('server-cloud-name')).toHaveText('Google Drive');
    await expect(section.getByTestId('server-cloud-status')).toContainText('V pořádku');
    await expect(section.getByTestId('server-cloud-lines')).toHaveText('Zálohy jsou v pořádku');
    await expect(section.getByTestId('server-cloud-used')).toHaveText(
      `42,3${NB}GiB z${NB}100${NB}GiB`,
    );
    await expect(section.getByTestId('server-cloud-free')).toHaveText(`57,7${NB}GiB`);
    await expect(section.getByRole('meter', { name: 'Zaplnění Google Drive' })).toHaveAttribute(
      'aria-valuenow',
      '42',
    );
    await expect(section.getByTestId('server-cloud-last')).toContainText(
      /^(dnes|včera) v\xa05:12před /,
    );
    await expect(section.getByTestId('server-cloud-size')).toHaveText(`1,21${NB}GiB`);
    await expect(section.getByTestId('server-cloud-encrypted')).toHaveText('Šifrovaná');
    await expect(section.getByTestId('server-cloud-copies')).toHaveText(
      `14${NB}z${NB}14${NB}kopií`,
    );
    await expect(section.getByTestId('server-cloud-next')).toHaveText(/^(dnes|zítra) v\xa05:12$/);
    await expect(section.getByTestId('server-cloud-backups-age')).toHaveText(
      `Stav ověřen před 6${NB}minutami`,
    );

    // Order on the page: NAS → cloud → printer.
    const tops = await page.evaluate(() =>
      ['server-nas-section', 'server-cloud-section', 'server-printer-card'].map(
        (id) =>
          document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect().top +
          window.scrollY,
      ),
    );
    expect(tops[0]!).toBeLessThan(tops[1]!);
    expect(tops[1]!).toBeLessThan(tops[2]!);

    // No account, e-mail or raw code anywhere on the page.
    const text = await page.getByTestId('server-view').innerText();
    expect(text).not.toMatch(/@|cloud_|google_drive|undefined|NaN/);
    await noSidewaysScroll(page);
  });

  test('odkaz na složku: nová záložka, noopener, cíl ≥ 44 px', async ({ page }) => {
    await open(page, 'cloud-ok');
    const link = page.getByTestId('server-cloud-link');
    await expect(link).toHaveText('Otevřít na Disku');
    await expect(link).toHaveAttribute(
      'href',
      'https://drive.google.com/drive/folders/demo-folder-0001',
    );
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    const box = (await link.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
  });

  test('dlaždice v přehledu Zařízení vede na kartu', async ({ page }) => {
    await open(page, 'cloud-ok');
    const tile = page.getByTestId('server-device-tile-cloud');
    await expect(tile).toContainText('Google Drive');
    await expect(tile).toContainText(`Zaplněno${NB}42${NB}%`);
    expect((await tile.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await tile.click();
    await expect(page.getByTestId('server-cloud-section')).toBeFocused();
  });

  test('stale: stará záloha je varování v kartě i ve verdiktu stránky', async ({ page }) => {
    await open(page, 'cloud-stale');
    const sentence = `Záloha na Google Drive je stará 41${NB}hodin`;
    await expect(page.getByTestId('server-headline')).toHaveText(sentence);
    await expect(page.getByTestId('server-hero-severity')).toHaveText('Pozor');
    const section = page.getByTestId('server-cloud-section');
    await expect(section.getByTestId('server-cloud-status')).toContainText('Pozor');
    await expect(section.getByTestId('server-cloud-lines')).toHaveText(sentence);
    await expect(section.getByTestId('server-cloud-last')).toContainText(`před 41${NB}hodinami`);
    await expect(section.getByTestId('server-cloud-card')).toHaveAttribute('data-tone', 'warn');
    // „Co s tím“ leads to the card with the evidence.
    await page.getByTestId('server-hero-fix').click();
    await expect(section).toBeFocused();
    // The host itself is healthy.
    await expect(page.getByTestId('server-device-tile-host')).not.toHaveAttribute('data-tone');
    await noSidewaysScroll(page);
  });

  test('missing: žádná záloha je kritická', async ({ page }) => {
    await open(page, 'cloud-missing');
    await expect(page.getByTestId('server-headline')).toHaveText(
      'Na Google Drive není žádná záloha',
    );
    await expect(page.getByTestId('server-hero-severity')).toHaveText('Kritické');
    const section = page.getByTestId('server-cloud-section');
    await expect(section.getByTestId('server-cloud-status')).toContainText('Kritické');
    await expect(section.getByTestId('server-cloud-last')).toHaveText('Žádná');
    await expect(section.getByTestId('server-cloud-copies')).toHaveText(`0${NB}z${NB}14${NB}kopií`);
    await expect(section.getByTestId('server-cloud-size')).toHaveCount(0);
    await noSidewaysScroll(page);
  });

  test('off: bez integrace žádná sekce ani dlaždice', async ({ page }) => {
    await open(page, 'cloud-off');
    await expect(page.getByTestId('server-nas-section')).toBeVisible();
    await expect(page.getByTestId('server-printer-card')).toBeVisible();
    await expect(page.getByTestId('server-cloud-section')).toHaveCount(0);
    await expect(page.getByTestId('server-device-tile-cloud')).toHaveCount(0);
    await expect(page.getByTestId('server-headline')).toHaveText('V pořádku');
  });

  for (const scenario of [
    'cloud-ok',
    'cloud-stale',
    'cloud-missing',
    'cloud-storage-warn',
    'cloud-unencrypted',
    'cloud-running',
    'cloud-loading',
    'cloud-error',
    'cloud-nolimit',
  ]) {
    test(`${scenario}: na 360 px nic nepřetéká a bloky jsou pod sebou`, async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 800 });
      await open(page, scenario);
      const section = page.getByTestId('server-cloud-section');
      await expect(section).toBeVisible();
      await noSidewaysScroll(page);
      const layout = await section.evaluate((root) => {
        const box = (testId: string) =>
          root.querySelector(`[data-testid="${testId}"]`)!.getBoundingClientRect();
        const card = box('server-cloud-card');
        const spill = Array.from(root.querySelectorAll('dd, dt, li, p, h2, h3, a, small'))
          .map((el) => ({ el, rect: el.getBoundingClientRect() }))
          .filter(({ rect }) => rect.width > 0)
          .filter(({ rect }) => rect.left < -0.5 || rect.right > window.innerWidth + 0.5)
          .map(({ el }) => el.textContent);
        return {
          storage: box('server-cloud-storage'),
          backups: box('server-cloud-backups'),
          card,
          spill,
        };
      });
      expect(layout.spill).toEqual([]);
      expect(layout.backups.top).toBeGreaterThanOrEqual(layout.storage.bottom);
      expect(layout.storage.right).toBeLessThanOrEqual(layout.card.right);
    });
  }

  test('desktop: úložiště a zálohy jsou vedle sebe a stejně široké', async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) < 1200, 'jen desktop');
    await open(page, 'cloud-ok');
    const storage = (await page.getByTestId('server-cloud-storage').boundingBox())!;
    const backups = (await page.getByTestId('server-cloud-backups').boundingBox())!;
    expect(Math.abs(storage.y - backups.y)).toBeLessThan(1);
    expect(backups.x).toBeGreaterThan(storage.x + storage.width);
    // The second block carries the divider padding; the columns themselves are equal.
    expect(Math.abs(storage.width - backups.width)).toBeLessThan(2);
    expect(Math.abs(storage.height - backups.height)).toBeLessThan(2);
  });
});
