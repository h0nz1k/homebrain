/** Drawn Roborock zones use the synthetic dev map and the recorded service connection. */
import { test, expect, type Locator, type Page } from '@playwright/test';
import { demoVectorMap } from '../../modules/robots/src/map/demo.js';
import {
  frameFor,
  toView,
  type MapRotation,
  type Ring,
} from '../../modules/robots/src/map/geometry.js';

const demo = demoVectorMap(1, 0, 30_000, 'dok');
if (!demo.available) throw new Error('Chybí testovací mapa.');
const map = demo.map;
const start: Ring[number] = [26_000, 30_700];
const finish: Ring[number] = [28_200, 33_100];
const zoneService = 'set_vacuum_zoned_cleaning';
const zoneCalls = (page: Page) =>
  page.evaluate((service) => {
    const { __hbRobotCalls } = window as unknown as {
      __hbRobotCalls: {
        type: string;
        domain: string;
        service: string;
        service_data: Record<string, number>;
        target: { entity_id: string };
      }[];
    };
    return __hbRobotCalls.filter((call) => call.service === service);
  }, zoneService);

async function open(page: Page, query = '') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/homebrain-roboti?robots=zoneClean${query}`);
  const button = page.getByTestId('zone-clean-btn');
  await button.click();
  const sheet = page.getByTestId('robots-zone-clean');
  await expect(sheet).toBeVisible();
  return sheet;
}

async function screenPoint(svg: Locator, point: Ring[number], rotation: MapRotation) {
  return svg.evaluate(
    (node, [x, y]) => {
      const projected = new DOMPoint(x, y).matrixTransform((node as SVGSVGElement).getScreenCTM()!);
      return { x: projected.x, y: projected.y };
    },
    toView(frameFor(map, 120, rotation), ...point),
  );
}

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
}

async function draw(page: Page, sheet: Locator, end = finish, rotation: MapRotation = 0) {
  const base = sheet.getByRole('img', { name: /^Mapa/ });
  await drag(
    page,
    await screenPoint(base, start, rotation),
    await screenPoint(base, end, rotation),
  );
}

test('otevře mapu, vyznačí oblast a až po potvrzení odešle jediný příkaz', async ({ page }) => {
  const sheet = await open(page);
  await expect(sheet.getByTestId('zone-selection')).toHaveCount(0);
  await draw(page, sheet);
  await expect(sheet.getByTestId('zone-selection')).toBeVisible();
  expect(await zoneCalls(page)).toEqual([]);
  const confirm = sheet.getByTestId('zone-confirm');
  await expect(confirm).toBeEnabled();
  expect((await confirm.boundingBox())!.height).toBeGreaterThanOrEqual(
    page.viewportSize()!.width >= 600 ? 48 : 44,
  );
  expect(await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await confirm.click();
  await expect(sheet).toHaveCount(0);
  const calls = await zoneCalls(page);
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({
    type: 'call_service',
    domain: 'roborock',
    service: zoneService,
    target: { entity_id: 'vacuum.demo_robot_1' },
  });
  const data = calls[0]!.service_data;
  expect(Object.keys(data).sort()).toEqual(['repeats', 'x1', 'x2', 'y1', 'y2']);
  for (const [field, expected] of Object.entries({
    x1: start[0],
    y1: start[1],
    x2: finish[0],
    y2: finish[1],
  })) {
    expect(Number.isInteger(data[field])).toBe(true);
    // Chromium rounds pointer events to CSS pixels.
    expect(Math.abs(data[field]! - expected)).toBeLessThan(75);
  }
  expect(data.repeats).toBe(1);
});

test('příliš malou oblast lze zahodit a chybu odeslání vidět v sheetu', async ({ page }) => {
  const sheet = await open(page, '&zona=chyba');
  await draw(page, sheet, [start[0] + 240, start[1] + 240]);
  await expect(sheet.getByText('Oblast je příliš malá.', { exact: false })).toBeVisible();
  await expect(sheet.getByTestId('zone-confirm')).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Nakreslit znovu' }).click();
  await expect(sheet.getByTestId('zone-selection')).toHaveCount(0);
  await draw(page, sheet);
  await sheet.getByTestId('zone-confirm').click();
  await expect(sheet.getByRole('alert')).toContainText('Robot neodpovídá.');
  await expect(sheet.getByTestId('zone-confirm')).toBeEnabled();
});

test('90° ve vynuceném letterboxu sedí na mapě a dovolí posun i změnu za roh', async ({ page }) => {
  const sheet = await open(page, '&otoceni=90');
  await page.addStyleTag({
    content: '.rb-zone-map { aspect-ratio: auto; height: 245px; width: 100%; }',
  });
  const base = sheet.getByRole('img', { name: /^Mapa/ });
  const overlay = sheet.getByTestId('zone-draw');
  expect(await overlay.getAttribute('viewBox')).toBe(await base.getAttribute('viewBox'));
  const checkPoint = await screenPoint(base, start, 90);
  expect(await screenPoint(overlay, start, 90)).toEqual(checkPoint);

  await draw(page, sheet, finish, 90);
  const selection = sheet.getByTestId('zone-selection');
  const before = (await selection.boundingBox())!;
  const center = { x: before.x + before.width / 2, y: before.y + before.height / 2 };
  await drag(page, center, { x: center.x + 14, y: center.y + 10 });
  const moved = (await selection.boundingBox())!;
  expect(moved.x - before.x).toBeCloseTo(14, 0);
  expect(moved.y - before.y).toBeCloseTo(10, 0);
  expect(moved.width).toBeCloseTo(before.width, 0);
  expect(moved.height).toBeCloseTo(before.height, 0);

  const handle = (await overlay.locator('[data-zone-corner="0"]').boundingBox())!;
  expect(handle.width).toBeGreaterThanOrEqual(43.99);
  expect(handle.height).toBeGreaterThanOrEqual(43.99);
  const grab = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
  await drag(page, grab, { x: grab.x - 12, y: grab.y - 8 });
  const resized = (await selection.boundingBox())!;
  expect(resized.width).toBeGreaterThan(moved.width + 10);
  expect(resized.height).toBeGreaterThan(moved.height + 6);
  expect(await zoneCalls(page)).toEqual([]);
});

test('majiteli ukáže důvod blokace, přístup jen pro čtení ovládání skryje', async ({ page }) => {
  await page.goto('/homebrain-roboti?robots=default');
  const button = page.getByTestId('zone-clean-btn');
  await expect(button).toBeDisabled();
  await expect(button).toHaveAccessibleDescription('Robot právě uklízí.');
  await expect(page.getByText('Robot právě uklízí.', { exact: true })).toBeVisible();
  await page.goto('/homebrain-roboti?robots=zoneClean&vektor=chyba');
  await expect(button).toHaveAccessibleDescription('Vektorová mapa není dostupná.');
  await page.goto('/homebrain-roboti?robots=zoneClean&session=custom-read');
  await expect(page.getByTestId('robots-readonly')).toBeVisible();
  await expect(button).toHaveCount(0);
});

const output = process.env.HB_ROBOT_ZONE_SHOTS;
if (output) {
  for (const [width, height] of [
    [360, 800],
    [800, 1280],
    [1280, 900],
  ] as const) {
    for (const theme of ['light', 'dark']) {
      test(`snímky zóny ${width} × ${height} ${theme}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        const sheet = await open(page, `&theme=${theme}&zona=chyba`);
        const capture = async (state: string) => {
          expect(await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
          await page.screenshot({
            path: `${output}/${width}x${height}-${theme}-${state}.png`,
            animations: 'disabled',
          });
        };
        await capture('prazdna');
        await draw(page, sheet, [30_700, 33_400]);
        await expect(sheet.getByTestId('zone-confirm')).toBeEnabled();
        await capture('obdelnik');
        await sheet.getByTestId('zone-confirm').click();
        await expect(sheet.getByRole('alert')).toContainText('Robot neodpovídá.');
        await capture('chyba');
        await sheet.getByRole('button', { name: 'Nakreslit znovu' }).click();
        await draw(page, sheet, [start[0] + 200, start[1] + 200]);
        await expect(sheet.getByText(/Oblast je příliš malá/)).toBeVisible();
        await capture('prilis-mala');
      });
    }
  }
}
