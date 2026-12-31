import { expect, test, type Page } from '@playwright/test';

// Ne-admin uživatelé (ADR-0002 Fáze 4). Dev mock: `?session=<role>` odpoví na
// `homebrain/session/get` jako integrace pro ne-admin účet s danou rolí (guest = bez mapování),
// `?role=` přepne mock data modulů (Rodina, Dnes) na stejnou roli.
// `?session=custom` = „Děda“ (#249): Energie, Topení, Počasí, Odpady a Roboti s úrovní `full`,
// jen robot 1. `?session=custom-read` = Roboti a Počasí jen pro čtení.

const OPENED: Array<[path: string, ready: (page: Page) => Promise<void>]> = [
  ['/homebrain-dnes', (page) => expect(page.getByTestId('today')).toBeVisible({ timeout: 20_000 })],
  [
    '/homebrain-odpady',
    (page) =>
      expect(page.getByText('Každá nádoba má svůj den', { exact: true })).toBeVisible({
        timeout: 20_000,
      }),
  ],
  [
    '/homebrain-pocasi',
    (page) => expect(page.getByTestId('weather-now-temp')).toBeVisible({ timeout: 20_000 }),
  ],
  [
    '/homebrain-rodina',
    (page) => expect(page.getByTestId('family')).toBeVisible({ timeout: 20_000 }),
  ],
  [
    '/homebrain-energie',
    (page) => expect(page.getByTestId('energy-price')).toBeVisible({ timeout: 20_000 }),
  ],
];

async function noSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

test.describe('Ne-admin dospělý', () => {
  for (const [path, ready] of OPENED) {
    test(`vidí ${path} bez stavu „Nemáte přístup“`, async ({ page }) => {
      await page.goto(`${path}?session=adult&role=adult`);
      await ready(page);
      await expect(page.getByTestId('hb-no-access')).toHaveCount(0);
      await noSidewaysScroll(page);
    });
  }

  test('Rodina: dospělý schvaluje povinnosti, ale nastavení kalendářů nevidí', async ({ page }) => {
    await page.goto('/homebrain-rodina?session=adult&role=adult');
    await expect(page.getByTestId('family')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('family-approve')).toBeVisible();
    await page.goto('/homebrain-rodina?session=adult&role=adult&rodina=empty');
    await expect(page.getByTestId('family')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Vyberte rodinný kalendář v Nastavení → Rodina.')).toHaveCount(0);
  });

  test('Nastavení zůstává jen pro správce', async ({ page }) => {
    await page.goto('/homebrain-nastaveni?session=adult&role=adult');
    await expect(page.getByTestId('hb-no-access')).toBeVisible({ timeout: 20_000 });
  });
});

test.describe('Uživatel bez role (guest)', () => {
  for (const [path] of OPENED) {
    test(`${path}: klidný stav „Nemáte přístup“, žádná data`, async ({ page }) => {
      await page.goto(`${path}?session=guest`);
      const state = page.getByTestId('hb-no-access');
      await expect(state).toBeVisible({ timeout: 20_000 });
      await expect(state).toContainText('Nemáte přístup');
      await expect(state).toContainText('Uživatelé a role');
      for (const id of ['today', 'family', 'weather-now-temp', 'energy-price']) {
        await expect(page.getByTestId(id)).toHaveCount(0);
      }
      await expect(page.getByText('Každá nádoba má svůj den', { exact: true })).toHaveCount(0);
      await noSidewaysScroll(page);
    });
  }
});

test('dítě: Energie je mimo jeho roli', async ({ page }) => {
  await page.goto('/homebrain-energie?session=child&role=child');
  await expect(page.getByTestId('hb-no-access')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('energy-price')).toHaveCount(0);
});

// Nákupy (#291) is adults only: child, kiosk and guest see no menu entry and no page.
for (const role of ['child', 'kiosk', 'guest']) {
  test(`${role}: Nákupy nejsou v navigaci a stránka je zavřená`, async ({ page }) => {
    await page.goto(`/homebrain-nakupy?session=${role}&role=${role}`);
    // The kiosk role always gets the Dnes kiosk, as before; the others „Nemáte přístup“.
    await expect(page.getByTestId(role === 'kiosk' ? 'today' : 'hb-no-access')).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByTestId('sp-row')).toHaveCount(0);
    await expect(page.getByTestId('hb-module-nav-shopping')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Nákupy' })).toHaveCount(0);
  });
}

for (const role of ['child', 'kiosk', 'guest']) {
  test(`${role}: Účtenky nejsou v navigaci a stránka je zavřená`, async ({ page }) => {
    await page.goto(`/homebrain-uctenky?session=${role}&role=${role}`);
    await expect(page.getByTestId(role === 'kiosk' ? 'today' : 'hb-no-access')).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByTestId('rc-row')).toHaveCount(0);
    await expect(page.getByTestId('hb-module-nav-receipts')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Účtenky' })).toHaveCount(0);
  });
}

const DEDA: Array<[path: string, ready: (page: Page) => Promise<void>]> = [
  ...OPENED.filter(([path]) =>
    ['/homebrain-odpady', '/homebrain-pocasi', '/homebrain-energie'].includes(path),
  ),
  [
    '/homebrain-topeni',
    (page) => expect(page.getByTestId('heating-full-open')).toBeVisible({ timeout: 20_000 }),
  ],
  [
    '/homebrain-roboti',
    (page) => expect(page.getByTestId('robots-view')).toBeVisible({ timeout: 20_000 }),
  ],
];
const SHOTS = 'test-results/module-access';

test.describe('Vlastní přístup (Děda)', () => {
  for (const [path, ready] of DEDA) {
    test(`vidí ${path} a navigaci jen s povolenými moduly`, async ({ page }) => {
      await page.goto(`${path}?session=custom`);
      await ready(page);
      await expect(page.getByTestId('hb-no-access')).toHaveCount(0);
      await expect(page.getByTestId('hb-module-nav').getByRole('link')).toHaveText([
        'Počasí',
        'Energie',
        'Topení',
        'Odpady',
        'Roboti',
      ]);
      await noSidewaysScroll(page);
    });
  }

  for (const path of [
    '/homebrain-dnes',
    '/homebrain-rodina',
    '/homebrain-recepty',
    '/homebrain-sit',
    '/homebrain-kuchyn',
    '/homebrain-nastaveni',
  ]) {
    test(`${path}: „Nemáte přístup“`, async ({ page }) => {
      await page.goto(`${path}?session=custom`);
      await expect(page.getByTestId('hb-no-access')).toBeVisible({ timeout: 20_000 });
      // Kuchyň má vždy kiosk rozložení bez horní lišty a navigace.
      if (path !== '/homebrain-kuchyn')
        await expect(page.getByTestId('hb-module-nav').getByRole('link')).toHaveCount(5);
    });
  }

  test('navigace přepne modul', async ({ page }) => {
    await page.goto('/homebrain-odpady?session=custom');
    await page.getByTestId('hb-module-nav-robots').click();
    await expect(page.getByTestId('robots-view')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('hb-module-nav-robots')).toHaveAttribute('aria-current', 'page');
  });

  test('Roboti: jen robot 1, s ovládáním', async ({ page }) => {
    await page.goto('/homebrain-roboti?session=custom&presets=demo&schedules=demo');
    await expect(page.getByTestId('robots-floor-1')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('robots-floor-2')).toHaveCount(0);
    await expect(page.getByTestId('robots-floor-3')).toHaveCount(0);
    await expect(page.getByTestId('robots-readonly')).toHaveCount(0);
    await expect(page.getByTestId('robots-preset-add')).toBeVisible();
    await expect(page.getByTestId('robots-schedule-add')).toBeVisible();
    // Společná pauza a noční klid platí pro všechny roboty.
    await expect(page.getByTestId('robots-schedules-settings')).toHaveCount(0);
  });

  test('Energie: správa faktur a tarifu jako u správce', async ({ page }, testInfo) => {
    await page.goto('/homebrain-energie?session=custom');
    const invoices = page.getByTestId('energy-invoices');
    await invoices.scrollIntoViewIfNeeded({ timeout: 20_000 });
    await expect(page.getByTestId('energy-invoice-upload')).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/energie-deda-${testInfo.project.name}.png` });
  });
});

test('Roboti jen pro čtení: stav ano, ovládání ne', async ({ page }) => {
  await page.goto('/homebrain-roboti?session=custom-read&presets=demo&schedules=demo');
  await expect(page.getByTestId('robots-readonly')).toContainText('Jen pro čtení', {
    timeout: 20_000,
  });
  await expect(page.getByTestId('robots-floor-2')).toBeVisible();
  for (const id of ['robots-preset-add', 'robots-schedule-add', 'robots-schedules-settings']) {
    await expect(page.getByTestId(id)).toHaveCount(0);
  }
  await expect(page.getByTestId('robots-start')).toBeDisabled();
  await noSidewaysScroll(page);
});

// Screenshoty do PR (#249): `HB_SCREENSHOTS=1`, jen projekt desktop; 390 a 1280, tmavý i světlý.
test('screenshoty přístupu po panelech', async ({ page }, testInfo) => {
  test.skip(!process.env.HB_SCREENSHOTS || testInfo.project.name !== 'desktop');
  test.setTimeout(180_000);
  const pages: Array<[name: string, url: string, ready: string]> = [
    ['roboti-deda', '/homebrain-roboti?session=custom&presets=demo&schedules=demo', 'robots-view'],
    [
      'roboti-cteni',
      '/homebrain-roboti?session=custom-read&presets=demo&schedules=demo',
      'robots-readonly',
    ],
    ['navigace-deda', '/homebrain-odpady?session=custom', 'hb-module-nav'],
    ['energie-deda', '/homebrain-energie?session=custom', 'energy-invoice-upload'],
  ];
  for (const [width, height] of [
    [390, 844],
    [1280, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const theme of ['dark', 'light']) {
      for (const [name, url, ready] of pages) {
        await page.goto(`${url}&theme=${theme}`);
        const target = page.getByTestId(ready);
        await target.scrollIntoViewIfNeeded({ timeout: 20_000 });
        await expect(target).toBeVisible();
        if (name !== 'energie-deda') await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({ path: `${SHOTS}/${name}-${width}-${theme}.png` });
      }
    }
  }
});
