/** Robot settings sheet (#272) on synthetic demo robots: open, write once, failures, layout. */
import { expect, test, type Page } from '@playwright/test';

type Call = { domain?: string; service?: string; service_data?: unknown; target?: unknown };
const calls = (page: Page) =>
  page.evaluate(() => (window as unknown as { __hbRobotCalls: Call[] }).__hbRobotCalls);
const settingsCalls = async (page: Page) =>
  (await calls(page)).filter(
    (call) =>
      ['number', 'time', 'switch', 'select'].includes(call.domain ?? '') ||
      (call.domain === 'vacuum' && call.service === 'locate'),
  );

async function openSettings(page: Page, query = '') {
  await page.goto(`/homebrain-roboti?robots=docked${query}`);
  await page.getByTestId('open-settings').click();
  await expect(page.getByTestId('robots-settings')).toBeVisible();
}

test('Nastavení otevře list s hlasitostí', async ({ page }) => {
  await openSettings(page);
  await expect(page.getByTestId('settings-volume')).toBeVisible();
  await expect(page.getByTestId('settings-volume')).toContainText('Hlasitost');
  await expect(page.getByTestId('settings-dust-collection').getByRole('radio')).toHaveText([
    'Automaticky',
    'Nízký',
    'Vyvážený',
    'Maximum',
  ]);
});

test('Pípnout zavolá vacuum.locate na robota', async ({ page }) => {
  await openSettings(page);
  await page.getByTestId('settings-locate').click();
  await expect
    .poll(() => settingsCalls(page))
    .toEqual([
      {
        type: 'call_service',
        domain: 'vacuum',
        service: 'locate',
        service_data: {},
        target: { entity_id: 'vacuum.demo_robot_1' },
      },
    ]);
});

test('Nerušit přepne switch robota a ukáže skutečný stav', async ({ page }) => {
  await openSettings(page);
  const dnd = page.getByTestId('settings-dnd');
  await expect(dnd).toHaveAttribute('aria-checked', 'true');
  await dnd.click();
  await expect(dnd).toHaveAttribute('aria-checked', 'false');
  await dnd.click();
  await expect(dnd).toHaveAttribute('aria-checked', 'true');
  expect((await settingsCalls(page)).map((c) => [c.service, c.target])).toEqual([
    ['turn_off', { entity_id: 'switch.demo_robot_1_do_not_disturb' }],
    ['turn_on', { entity_id: 'switch.demo_robot_1_do_not_disturb' }],
  ]);
});

test('Hlasitost a čas se zapíšou jednou, ne při každém kroku', async ({ page }) => {
  await openSettings(page);
  const plus = page.getByRole('button', { name: 'Zvýšit: Hlasitost' });
  for (let i = 0; i < 3; i += 1) await plus.click();
  await expect.poll(() => settingsCalls(page), { timeout: 5000 }).toHaveLength(1);
  expect((await settingsCalls(page))[0]).toMatchObject({
    domain: 'number',
    service: 'set_value',
    service_data: { value: 43 },
  });
  const start = page.getByTestId('settings-dnd-start');
  await start.fill('23:15');
  expect(await settingsCalls(page)).toHaveLength(1);
  await start.press('Enter');
  await expect.poll(() => settingsCalls(page)).toHaveLength(2);
  expect((await settingsCalls(page))[1]).toMatchObject({
    domain: 'time',
    service: 'set_value',
    service_data: { time: '23:15:00' },
  });
});

test('Neúspěšný zápis ukáže chybu a ovládání zůstane na skutečném stavu', async ({ page }) => {
  await openSettings(page, '&nastaveni=chyba');
  const dnd = page.getByTestId('settings-dnd');
  await dnd.click();
  await expect(page.getByTestId('settings-error')).toContainText('Robot neodpovídá');
  await expect(dnd).toHaveAttribute('aria-checked', 'true');
});

test('Řádky se vejdou a mají 44px cíle', async ({ page }) => {
  await openSettings(page);
  const sheet = page.getByTestId('robots-settings');
  const layout = await sheet.evaluate((root) => {
    const targets = Array.from(
      root.querySelectorAll<HTMLElement>('button, input[type=time], [role=radio]'),
    ).filter((el) => el.getClientRects().length && el.getAttribute('role') !== 'switch');
    return {
      overflow: root.scrollWidth > root.clientWidth + 1,
      small: targets
        .map((el) => el.getBoundingClientRect())
        // 44 px intent; up to 0.5 px below is sub-pixel layout rounding (43.99999 on S21).
        .filter((box) => box.height < 44 - 0.5)
        .map((box) => box.height),
    };
  });
  expect(layout.overflow).toBe(false);
  expect(layout.small).toEqual([]);
});
