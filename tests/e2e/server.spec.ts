import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const SCREENSHOT_DIR = 'test-results/server-nas-r7';

interface TextContrast {
  text: string;
  fontSize: number;
  ratio: number;
}

/**
 * WCAG contrast of every visible text element under `selector` against its composited
 * background (ancestor background colours, normalised through a canvas so color-mix works).
 */
async function textContrast(page: Page, selector: string): Promise<TextContrast[]> {
  return page.locator(selector).evaluateAll((roots) => {
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    const rgba = (css: string): [number, number, number, number] => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = '#000';
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      return [r!, g!, b!, a! / 255];
    };
    const over = (top: number[], base: number[]) =>
      base.map((c, i) => top[i]! * top[3]! + c * (1 - top[3]!));
    const background = (el: Element) => {
      const layers: number[][] = [];
      for (let node: Element | null = el; node; node = node.parentElement) {
        const color = rgba(getComputedStyle(node).backgroundColor);
        if (color[3] > 0) layers.push(color);
        if (color[3] >= 1) break;
      }
      return layers.reverse().reduce((base, layer) => over(layer, base), [255, 255, 255]);
    };
    const luminance = (rgb: number[]) => {
      const [r, g, b] = rgb.map((c) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    return roots.flatMap((root) =>
      [root, ...Array.from(root.querySelectorAll('*'))].flatMap((el) => {
        const own = Array.from<ChildNode>(el.childNodes)
          .filter((n) => n.nodeType === Node.TEXT_NODE)
          .map((n) => n.textContent!.trim())
          .join(' ')
          .trim();
        const style = getComputedStyle(el);
        const fontSize = parseFloat(style.fontSize);
        if (!own || !fontSize || el.getClientRects().length === 0) return [];
        if (style.visibility === 'hidden') return [];
        const bg = background(el);
        const fg = over(rgba(style.color), bg);
        const [hi, lo] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
        return [
          { text: own, fontSize, ratio: Math.round(((hi! + 0.05) / (lo! + 0.05)) * 100) / 100 },
        ];
      }),
    );
  });
}

// Server (dev mock: synthetic Proxmox host with 4 VMs, `?server=` scenario).

async function noSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

/**
 * Guest sheet fully open: the rise/fade animation fades from opacity 0 (a screenshot taken
 * earlier looks see-through) and the 24 h history arrives after a short mock delay.
 */
async function sheetSettled(page: Page) {
  const sheet = page.getByTestId('server-guest-sheet');
  await expect(sheet.getByTestId('server-guest-trend-cpu')).toBeVisible();
  await expect(sheet.getByTestId('server-guest-trend-memory')).toBeVisible();
  await sheet.evaluate((el) =>
    Promise.all(
      el
        .closest('.hb-scrim')!
        .getAnimations({ subtree: true })
        .filter((a) => a.effect?.getTiming().iterations !== Infinity)
        .map((a) => a.finished),
    ),
  );
  await expect(sheet).toHaveCSS('opacity', '1');
  await expect(sheet.locator('xpath=..')).toHaveCSS('opacity', '1');
}

/** Check actual text lines and bounds in both the host and NAS charts. */
async function expectChartLabelsToFit(page: Page) {
  const issues = await page.locator('.srv-chart').evaluateAll((charts) =>
    charts.flatMap((chart) => {
      const bounds = chart.getBoundingClientRect();
      return Array.from(
        chart.querySelectorAll('.srv-chart-row > *, .srv-chart-times > *, .srv-chart-legend > *'),
      ).flatMap((label) => {
        const range = document.createRange();
        range.selectNodeContents(label);
        const rects = Array.from(range.getClientRects());
        const wraps = new Set(rects.map((rect) => Math.round(rect.top))).size > 1;
        const spills = rects.some(
          (rect) => rect.left < bounds.left - 1 || rect.right > bounds.right + 1,
        );
        const overlaps =
          label.nextElementSibling &&
          (() => {
            const current = label.getBoundingClientRect();
            const next = label.nextElementSibling.getBoundingClientRect();
            return next.width > 0 && current.bottom > next.top && current.right > next.left + 1;
          })();
        return wraps || spills || overlaps ? [label.textContent] : [];
      });
    }),
  );
  expect(issues).toEqual([]);
}

test.describe('Infrastruktura', () => {
  test('přehled: verdikt, uptime, dlaždice, disky a VM podle RAM', async ({ page }) => {
    await page.goto('/homebrain-server');
    const hero = page.getByTestId('server-hero');
    await expect(hero).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('server-headline')).toHaveText('V pořádku');
    await expect(hero).toContainText('zařízení');
    await expect(page.getByTestId('server-host-meta')).toContainText(/běží 9\sdní/);
    for (const id of ['cpu', 'ram', 'temp', 'net'])
      await expect(page.getByTestId(`server-tile-${id}`)).toBeVisible();
    await expect(page.getByTestId('server-trend-cpu')).toBeVisible();
    await expect(page.getByTestId('server-disk')).toHaveCount(2);
    const vms = page.getByTestId('server-vm');
    await expect(vms).toHaveCount(4);
    await expect(vms.first()).toContainText('home-assistant');
    await expect(vms.first()).toHaveAttribute('data-vmid', '101');
    await expect(page.getByRole('heading', { level: 1, name: 'Infrastruktura' })).toHaveClass(
      /hb-sr-only/,
    );
    // By-device layout: hero has NO rings, device tiles exist in Zařízení card
    await expect(page.locator('.srv-ring')).toHaveCount(0);
    await expect(page.getByTestId('server-device-tile-host')).toBeVisible();
    await expect(page.getByTestId('server-device-tile-guests')).toBeVisible();
    await noSidewaysScroll(page);
  });

  test('paměť nad 85 % = „Pozor“ v hero i na dlaždici', async ({ page }) => {
    await page.goto('/homebrain-server?server=warn');
    await expect(page.getByTestId('server-headline')).toHaveText(/^Paměť 87\s%$/, {
      timeout: 20_000,
    });
    await expect(page.getByTestId('server-tile-ram')).toHaveAttribute('data-tone', 'warn');
    await expect(page.getByTestId('server-hero')).toHaveAttribute('data-server-state', 'warn');
    const chart = page.getByTestId('server-trend-memory');
    await expect(chart.getByText(/^limit 85\s%$/)).toBeVisible();
    await expect(chart.locator('.srv-chart-limit')).toHaveAttribute('stroke-dasharray', '4 3');
  });

  test('nedostupný server je klidný stav', async ({ page }) => {
    await page.goto('/homebrain-server?server=down');
    await expect(page.getByTestId('server-headline')).toHaveText('Server nedostupný', {
      timeout: 20_000,
    });
    await expect(page.getByTestId('server-tile-cpu')).toHaveCount(0);
    await expect(page.getByTestId('server-tile-temp')).toHaveCount(0);
    await expect(page.getByTestId('server-disks')).toHaveCount(0);
    await noSidewaysScroll(page);
  });

  test('Glances API mimo provoz: VM s vysvětlením, zbytek běží', async ({ page }) => {
    await page.goto('/homebrain-server?server=apidown');
    await expect(page.getByTestId('server-vms-note')).toContainText('neodpovídá', {
      timeout: 20_000,
    });
    await expect(page.getByTestId('server-tile-cpu')).toBeVisible();
  });

  test('VM řádky se nevejdou mimo kartu (telefon i desktop)', async ({ page }) => {
    await page.goto('/homebrain-server?theme=light');
    await expect(page.getByTestId('server-vm').first()).toBeVisible({ timeout: 20_000 });
    const spill = await page.evaluate(() => {
      const card = document.querySelector('[data-testid="server-vms"]')!.getBoundingClientRect();
      return Array.from(document.querySelectorAll('[data-testid="server-vm"] *'))
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width > 0 && (r.right > card.right + 1 || r.left < card.left - 1)).length;
    });
    expect(spill).toBe(0);
    await noSidewaysScroll(page);
  });

  test('data Proxmoxu se vejdou na telefon i tablet', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/homebrain-server?server=proxmox-ok');
    const guests = page.getByTestId('server-proxmox-guest');
    await expect(guests).toHaveCount(5, { timeout: 20_000 });
    await expect(guests.last()).toContainText('Vypnuto');
    await expect(page.getByTestId('server-proxmox-backup')).toBeVisible();
    await noSidewaysScroll(page);
    await page.setViewportSize({ width: 800, height: 1280 });
    await noSidewaysScroll(page);
  });

  test('hostitel, hosté a detail hosta (360/800/1440, světlý i tmavý)', async ({
    page,
  }, testInfo) => {
    // Sets its own viewports: one project is enough, six layouts need more than 30 s.
    test.skip(testInfo.project.name !== 'desktop', 'viewporty si nastavuje sám');
    test.setTimeout(120_000);
    for (const theme of ['light', 'dark'] as const) {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(`/homebrain-server?server=proxmox-ok&theme=${theme}`);
      await expect(page.getByTestId('server-host-meta')).toContainText('Proxmox VE', {
        timeout: 20_000,
      });
      await expect(page.getByTestId('server-headline')).toHaveText(
        /^1 upozornění · ha-vm má plnou paměť \(93\s%\)$/,
      );
      await expect(page.getByTestId('server-node-state')).toHaveText(' · Připojen');
      await expect(
        page.getByTestId('server-host-section').getByTestId('server-proxmox-storage'),
      ).toHaveCount(2);
      await expect(page.getByTestId('server-host-consumers')).toContainText('web');
      await expect(page.getByTestId('server-proxmox-node')).toHaveCount(0);
      const guests = page.getByTestId('server-proxmox-guest');
      await expect(guests.first()).toContainText('web');
      for (const [width, height] of [
        [360, 800],
        [800, 1280],
        [1440, 900],
      ] as const) {
        await page.setViewportSize({ width, height });
        await page.evaluate(() => window.scrollTo(0, 0));
        await noSidewaysScroll(page);
        // Phone: no process count to wrap onto its own line.
        await expect(page.locator('.srv-meta-procs')).toBeVisible({ visible: width > 480 });
        // Disk I/O: „čtení …“ and „zápis …“ each on one line.
        const ioLines = await page
          .locator('[data-testid="server-host-diskio"] > span')
          .evaluateAll((els) => els.map((el) => el.getClientRects().length));
        expect(ioLines).toEqual([1, 1]);
        const spill = await page.evaluate(() => {
          const rows = Array.from(
            document.querySelectorAll('[data-testid="server-proxmox-guest"]'),
          );
          return rows.flatMap((row) => {
            const box = row.getBoundingClientRect();
            return Array.from(row.querySelectorAll('*'))
              .map((el) => el.getBoundingClientRect())
              .filter((r) => r.width > 0 && (r.right > box.right + 11 || r.left < box.left - 11));
          }).length;
        });
        expect(spill).toBe(0);
        if (process.env.SERVER_SCREENSHOTS)
          await page.screenshot({
            path: `test-results/server-pve-detail-r1/server-proxmox-${width}-${theme}.png`,
            fullPage: true,
          });
        await page.getByRole('button', { name: /^ha-vm, VM 101/ }).click();
        const sheet = page.getByTestId('server-guest-sheet');
        await expect(sheet).toBeVisible();
        await expect(sheet.getByTestId('server-guest-trend-cpu')).toBeVisible();
        await expect(sheet.getByTestId('server-guest-trend-memory')).toBeVisible();
        await noSidewaysScroll(page);
        if (process.env.SERVER_SCREENSHOTS)
          await page.screenshot({
            path: `test-results/server-pve-detail-r1/server-guest-sheet-${width}-${theme}.png`,
          });
        await page.getByRole('button', { name: 'Zavřít' }).click();
        await expect(sheet).toHaveCount(0);
      }
    }
  });

  test('disk VM ze senzoru uvnitř VM: varování v hlavičce, VM bez senzoru neznámé', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'viewporty si nastavuje sám');
    test.setTimeout(120_000);
    const dir = 'test-results/server-vm-disk';
    for (const theme of ['dark', 'light'] as const) {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(`/homebrain-server?server=proxmox-guest-disk-warn&theme=${theme}`);
      await expect(page.getByTestId('server-headline')).toHaveText(
        /^2 upozornění · ha-vm má plnou paměť \(93\s%\)$/,
        { timeout: 20_000 },
      );
      await expect(page.getByTestId('server-hero')).toContainText(/web má plný disk \(87\s%\)/);
      const web = page.getByRole('button', { name: /^web, VM 102/ });
      await expect(web.locator('.srv-gm[data-tone="warn"]')).toContainText(
        /87\s%\splno · 8,3\sGiB\svolno/,
      );
      for (const [width, height] of [
        [360, 800],
        [800, 1280],
        [1280, 900],
      ] as const) {
        await page.setViewportSize({ width, height });
        await page.evaluate(() => window.scrollTo(0, 0));
        await noSidewaysScroll(page);
        if (process.env.SERVER_SCREENSHOTS)
          await page.getByTestId('server-guests-section').screenshot({
            path: `${dir}/server-vm-disk-warn-${width}-${theme}.png`,
          });
        await web.click();
        const sheet = page.getByTestId('server-guest-sheet');
        await expect(sheet.getByTestId('server-guest-disk-source')).toHaveText('údaj zevnitř VM');
        await expect(sheet.getByTestId('server-guest-disk')).toHaveText(
          /^87\s%\splno · 8,3\sGiB\svolno$/,
        );
        await sheetSettled(page);
        await noSidewaysScroll(page);
        if (process.env.SERVER_SCREENSHOTS)
          await page.screenshot({ path: `${dir}/server-vm-disk-sheet-${width}-${theme}.png` });
        await page.getByRole('button', { name: 'Zavřít' }).click();
        await expect(sheet).toHaveCount(0);
      }

      await page.setViewportSize({ width: 360, height: 800 });
      await page.goto(`/homebrain-server?server=proxmox-vm-no-assign&theme=${theme}`);
      const worker = page.getByRole('button', { name: /^worker, VM 106/ });
      await expect(worker).toContainText(/neznámé · přiděleno 20,0\sGiB/, { timeout: 20_000 });
      await worker.click();
      await expect(page.getByTestId('server-guest-disk-hint')).toHaveText(
        'Přiřaď senzor v nastavení modulu Infrastruktura',
      );
      await sheetSettled(page);
      await noSidewaysScroll(page);
      if (process.env.SERVER_SCREENSHOTS)
        await page.screenshot({ path: `${dir}/server-vm-no-assign-sheet-360-${theme}.png` });
    }
  });

  test('bez Glances drží hostitele data z Proxmoxu', async ({ page }) => {
    await page.goto('/homebrain-server?server=proxmox-noglances');
    await expect(page.getByTestId('server-glances-down')).toContainText('z Proxmoxu', {
      timeout: 20_000,
    });
    // By-device layout: host device tile shows CPU from Proxmox node, guests section with 5 guests
    await expect(page.getByTestId('server-device-tile-host')).toBeVisible();
    await expect(page.getByTestId('server-device-tile-guests')).toBeVisible();
    await expect(page.getByTestId('server-proxmox-guest')).toHaveCount(5);
    await noSidewaysScroll(page);
  });

  test('zastaralá záloha: verdikt, karta a bez vodorovného posunu (360/800/1280)', async ({
    page,
  }) => {
    await page.goto('/homebrain-server?server=proxmox-backup-stale&theme=light');
    await expect(page.getByTestId('server-headline')).toHaveText(
      /^Poslední záloha je stará 395\sdní$/,
      { timeout: 20_000 },
    );
    const card = page.getByTestId('server-proxmox-backup');
    await expect(card).toHaveAttribute('data-tone', 'crit');
    await expect(page.getByTestId('server-backup-age')).toHaveText(/^před 395\sdny$/);
    await expect(card).toContainText(/17\ss/);
    await expect(page.getByTestId('server-backup-run')).toHaveText('úspěšný');
    await expect(page.getByTestId('server-backup-stale')).toHaveText('Kritické');
    // Evidence next to the verdict: „Co s tím“ (primary, severity tone) scrolls to the card.
    const fix = page.getByTestId('server-hero-fix');
    await expect(fix).toHaveAttribute('data-tone', 'crit');
    expect((await fix.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await fix.click();
    await expect(card).toBeFocused();
    await expect(card).toBeInViewport();
    for (const [width, height] of [
      [360, 800],
      [800, 1280],
      [1280, 900],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => window.scrollTo(0, 0));
      await noSidewaysScroll(page);
      const spill = await card.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return Array.from(el.querySelectorAll('*'))
          .map((child) => child.getBoundingClientRect())
          .filter((r) => r.width > 0 && (r.right > box.right + 1 || r.left < box.left - 1)).length;
      });
      expect(spill).toBe(0);
      if (process.env.SERVER_SCREENSHOTS) {
        await page.screenshot({
          path: `test-results/server-r4/server-backup-stale-${width}.png`,
          fullPage: true,
        });
      }
    }
  });

  test('desktop: záloha v sekci hostitele, stav hostů jako odznak', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/homebrain-server?server=proxmox-ok&theme=light');
    const guests = page.getByTestId('server-proxmox-guest');
    await expect(guests).toHaveCount(5, { timeout: 20_000 });
    await expect(page.getByTestId('server-guest-state')).toHaveText([
      'Běží',
      'Běží',
      'Běží',
      'Běží',
      'Vypnuto',
    ]);
    // By-device layout: the backup belongs to the host, the guest list to its own section.
    await expect(
      page.getByTestId('server-host-section').getByTestId('server-proxmox-backup'),
    ).toBeVisible();
    await expect(
      page.getByTestId('server-guests-section').getByTestId('server-proxmox-guests'),
    ).toBeVisible();
    const list = (await page.getByTestId('server-proxmox-guests').boundingBox())!;
    const guestsSection = (await page.getByTestId('server-guests-section').boundingBox())!;
    expect(list.width).toBeGreaterThan(guestsSection.width * 0.9);
    // Guest warning in the verdict: „Co s tím“ focuses the guest's row.
    await page.getByTestId('server-hero-fix').click();
    await expect(page.getByRole('button', { name: /^ha-vm, VM 101/ })).toBeFocused();
    await noSidewaysScroll(page);
    if (process.env.SERVER_SCREENSHOTS)
      await page.screenshot({ path: 'test-results/server-r4/server-ok-1280.png', fullPage: true });
  });

  test('bez senzoru zálohy jen poznámka, žádné varování', async ({ page }) => {
    await page.goto('/homebrain-server?server=proxmox-backup-missing');
    await expect(page.getByTestId('server-headline')).toHaveText(/^1 upozornění · ha-vm/, {
      timeout: 20_000,
    });
    await expect(page.getByTestId('server-proxmox-backup')).toContainText(
      'Údaje o zálohách nejsou k dispozici',
    );
  });
});

// ---- NAS (Synology DSM) ----

test.describe('karta Zařízení (by-device layout)', () => {
  test('karta Zařízení: dlaždice a skok na sekci', async ({ page }) => {
    await page.goto('/homebrain-server?server=nas-ok&theme=light');
    // Device tiles visible in stable order
    const devCard = page.getByTestId('server-devices-card');
    await expect(devCard).toBeVisible({ timeout: 20_000 });
    const hostTile = page.getByTestId('server-device-tile-host');
    const nasTile = page.getByTestId('server-device-tile-nas-0');
    await expect(hostTile).toBeVisible();
    await expect(nasTile).toBeVisible();
    // Host tile before NAS tile in DOM order
    const tileOrder = await page.evaluate(() => {
      const host = document.querySelector('[data-testid="server-device-tile-host"]');
      const nas = document.querySelector('[data-testid="server-device-tile-nas-0"]');
      return host && nas
        ? host.compareDocumentPosition(nas) & Node.DOCUMENT_POSITION_FOLLOWING
        : null;
    });
    expect(tileOrder).toBeTruthy();
    // Click NAS tile → NAS section scrolls into view and receives focus
    await nasTile.click();
    const nasSection = page.getByTestId('server-nas-section');
    await expect(nasSection).toBeFocused();
    await expect(nasSection).toBeInViewport();
  });

  test('screenshoty by-device (full-ok, full-nas-warn, full-guest-warn, nas-ok, proxmox-ok)', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'screenshots: desktop project only');
    test.setTimeout(300_000);
    const BDIR = 'test-results/server-by-device';
    mkdirSync(BDIR, { recursive: true });
    for (const scenario of [
      'full-ok',
      'full-nas-warn',
      'full-guest-warn',
      'nas-ok',
      'proxmox-ok',
    ] as const) {
      for (const theme of ['light', 'dark'] as const) {
        for (const [w, h] of [
          [360, 800],
          [800, 1280],
          [1440, 900],
        ] as const) {
          await page.setViewportSize({ width: w, height: h });
          await page.goto(`/homebrain-server?server=${scenario}&theme=${theme}`);
          await expect(page.getByTestId('server-hero')).toBeVisible({ timeout: 20_000 });
          await expect(page.locator('.hb-shell')).toHaveAttribute('data-theme', theme);
          // Device tiles exist for full-* and nas/proxmox scenarios that have multiple devices
          if (scenario !== 'proxmox-ok' || w > 360) {
            await expect(page.getByTestId('server-devices-card')).toBeVisible();
          }
          await noSidewaysScroll(page);
          await page.screenshot({
            path: `${BDIR}/${scenario}-${theme}-${w}x${h}.png`,
            fullPage: true,
          });
        }
      }
    }
  });
});

// ---- NAS (Synology DSM) ----

test.describe('NAS Synology', () => {
  test('nas-ok: karta NAS se zobrazí se stavem V pořádku', async ({ page }) => {
    await page.goto('/homebrain-server?server=nas-ok');
    const card = page.getByTestId('server-nas-card');
    await expect(card).toBeVisible({ timeout: 20_000 });
    // N5: title shows model, subtitle shows type + version
    await expect(page.getByTestId('server-nas-name')).toHaveText('DS-TEST');
    await expect(page.getByTestId('server-nas-model')).toContainText('Synology');
    await expect(page.getByTestId('server-nas-status')).toContainText('V pořádku');
    await expect(page.getByTestId('server-nas-dsm-link')).toBeVisible();
    await expect(page.getByTestId('server-nas-dsm-link')).toHaveAttribute('target', '_blank');
    await expect(page.getByTestId('server-disk')).toHaveCount(2);
    await expect(page.getByTestId('server-disk').first()).toContainText(
      'využito 38,5 GiB z 93,9 GiB',
    );
    await expect(page.getByTestId('server-host-section').getByTestId('server-disks')).toContainText(
      'Systémový disk',
    );
    await expect(page.locator('.srv-ring')).toHaveCount(0);
    await expect(page.getByTestId('server-trend-temperature').getByRole('img')).toBeVisible();
    await expect(page.getByTestId('server-vms')).toHaveCount(0);
    await expect(page.getByTestId('server-vms-note')).toHaveText(
      'Virtuální stroje se zobrazí po zapnutí webového serveru Glances.',
    );
    const trends = page.getByTestId('server-nas-trends');
    for (const [id, title] of [
      ['cpu', 'Procesor NAS'],
      ['memory', 'Paměť NAS'],
      ['net', 'Síť NAS'],
    ] as const) {
      const trend = trends.getByTestId(`server-nas-trend-${id}`);
      await expect(trend.getByText(`${title} · 24 h`)).toBeVisible();
      await expect(trend.getByText(/^špička /)).toBeVisible();
      await expect(trend.getByText('před 24 h')).toBeVisible();
      await expect(trend.getByText('před 12 h')).toBeVisible();
      await expect(trend.getByText('teď')).toBeVisible();
      await expect(trend.getByText('0', { exact: true })).toBeVisible();
    }
    const network = trends.getByTestId('server-nas-trend-net');
    await expect(network.getByRole('img', { name: /stahování.*odesílání/ })).toBeVisible();
    await expect(network.locator('g[data-series] polyline')).toHaveCount(2);
    await expect(network.locator('g[data-series="net_up"] polyline')).toHaveCSS(
      'stroke-dasharray',
      '4px, 3px',
    );
    const hostNetwork = page.getByTestId('server-trend-rx');
    await expect(hostNetwork.locator('g[data-series="tx"] polyline')).toHaveCSS(
      'stroke-dasharray',
      '4px, 3px',
    );
    await expect(hostNetwork.locator('.srv-chart-legend > span')).toHaveText([
      'stahování',
      'odesílání',
    ]);
    await expect(network.locator('.srv-chart-legend > span')).toHaveText([
      'stahování',
      'odesílání',
    ]);
    await noSidewaysScroll(page);
  });

  test('nas-warn: 88 % svazek a forecast v kartě + warn hero', async ({ page }) => {
    await page.goto('/homebrain-server?server=nas-warn');
    await expect(page.getByTestId('server-nas-card')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('server-headline')).toHaveText(
      'Svazek 1 na DS‑TEST je zaplněn na 88 %',
    );
    await expect(page.getByTestId('server-hero-detail')).toHaveText(
      'Při současném tempu bude plný za ~25 dní.',
    );
    await expect(page.getByTestId('server-nas-forecast')).toContainText('25');
    await expect(page.getByTestId('server-host-meta')).toContainText('běží 9 dní 6 h');
    await expect(page.getByTestId('server-nas-uptime-sh')).toHaveText('běží 9 dní 6 h');
    await expect(page.getByTestId('server-nas-volume')).toContainText('1,76 TiB z 2,00 TiB');
    await expect(page.getByTestId('server-nas-drive-temp').first()).toContainText('44 °C');
    const nasTile = page.getByTestId('server-device-tile-nas-0');
    await expect(nasTile).toContainText('DS-TEST');
    await expect(nasTile).toContainText('Svazek 88 %');
    await expect(nasTile).toHaveAttribute('data-tone', 'warn');
    await expect(page.locator('.srv-ring')).toHaveCount(0);
    await expect(page.getByTestId('server-hero').getByText('Živě')).toHaveAttribute(
      'data-tone',
      'ok',
    );
    await expect(page.getByTestId('server-nas-update')).toHaveText(
      'Aktualizace DSM 7.3 k dispozici',
    );
    // Update info must NOT turn the hero amber on its own (verdict has volume warn, not update)
    const updateEl = page.getByTestId('server-nas-update');
    await expect(updateEl).toBeVisible();
    await noSidewaysScroll(page);
  });

  test('nas-crit: degradovaný svazek + crashed disk = kritické v hero', async ({ page }) => {
    await page.goto('/homebrain-server?server=nas-crit');
    await expect(page.getByTestId('server-nas-card')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('server-headline')).toHaveText('Disk 1 na DS‑TEST selhal');
    await expect(page.getByTestId('server-hero-detail')).toHaveText(
      'Svazek 1 běží bez redundance – vyměňte disk.',
    );
    await expect(page.getByTestId('server-nas-volume-status')).toContainText('degradovaný');
    await expect(page.getByTestId('server-nas-drive-status').first()).toContainText('selhal');
    await expect(page.getByTestId('server-nas-drive').first()).toContainText('vyměňte disk');
    const meter = page.getByTestId('server-nas-volume').getByRole('meter');
    await expect(meter).toHaveAttribute('aria-valuenow', '65');
    // Degraded volume: amber bar, never the neutral blue; the NAS tile carries the crit state.
    await expect(meter).toHaveAttribute('data-tone', 'warn');
    await expect(page.getByTestId('server-device-tile-nas-0')).toHaveAttribute('data-tone', 'crit');
    await expect(page.getByTestId('server-nas-volume')).toContainText('1,30 TiB z 2,00 TiB');
    await expect(page.getByTestId('server-nas-update')).toHaveText(
      'Aktualizace DSM až po opravě svazku',
    );
    await expect(page.getByTestId('server-hero-severity').locator('.hb-dot')).toHaveCount(1);
    await expect(page.getByTestId('server-nas-status').locator('.hb-dot')).toHaveCount(1);
    await expect(page.getByTestId('server-nas-name')).toHaveText('DS-TEST');
    await expect(page.getByTestId('server-nas-model')).toContainText('NAS Synology');
    await noSidewaysScroll(page);
  });

  test('nas-off: sekce NAS se nezobrazí', async ({ page }) => {
    await page.goto('/homebrain-server?server=nas-off');
    await expect(page.getByTestId('server-hero')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('server-nas-section')).toHaveCount(0);
  });

  test('screenshoty NAS (360/800/1440, světlý i tmavý)', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'screenshots: desktop project only');
    test.setTimeout(240_000);
    const contrast: Record<string, { min: TextContrast | null; failedDisk?: TextContrast[] }> = {};
    for (const scenario of ['nas-ok', 'nas-warn', 'nas-crit'] as const) {
      for (const theme of ['light', 'dark'] as const) {
        for (const [w, h] of [
          [360, 800],
          [800, 1280],
          [1440, 900],
        ] as const) {
          await page.setViewportSize({ width: w, height: h });
          await page.goto(`/homebrain-server?server=${scenario}&theme=${theme}`);
          await expect(page.getByTestId('server-nas-card')).toBeVisible({ timeout: 20_000 });
          await expect(page.locator('.hb-shell')).toHaveAttribute('data-theme', theme);
          await expect(page.getByTestId('server-nas-trend-net').getByRole('img')).toBeVisible();
          await expect(page.getByTestId('server-trend-temperature').getByRole('img')).toBeVisible();
          const factsPerRow = await page
            .getByTestId('server-nas-facts')
            .locator(':scope > div')
            .evaluateAll((facts) => {
              const rows = new Map<number, number>();
              for (const fact of facts) {
                const top = fact.getBoundingClientRect().top;
                rows.set(top, (rows.get(top) ?? 0) + 1);
              }
              return [...rows.values()];
            });
          expect(factsPerRow).toEqual(w === 1440 ? [4] : [2, 2]);
          const factEdges = await page
            .getByTestId('server-nas-facts')
            .locator(':scope > div')
            .evaluateAll((facts) =>
              facts.map((f) => {
                const { left, right } = f.getBoundingClientRect();
                return [Math.round(left), Math.round(right)];
              }),
            );
          // No empty slot: the second row starts and ends with the first one.
          if (w !== 1440) {
            expect(factEdges[2]![0]).toBe(factEdges[0]![0]);
            expect(factEdges[3]![1]).toBe(factEdges[1]![1]);
          }
          const chartTops = await page
            .locator('.srv-tile .srv-chart-plot')
            .evaluateAll((plots) => plots.map((p) => Math.round(p.getBoundingClientRect().top)));
          expect(chartTops).toHaveLength(4);
          if (w === 1440) expect(new Set(chartTops).size).toBe(1);
          else expect([chartTops[1], chartTops[3]]).toEqual([chartTops[0], chartTops[2]]);
          const legendLines = await page
            .locator('.srv-chart-legend')
            .evaluateAll((legends) =>
              legends.map(
                (l) =>
                  new Set(Array.from(l.children, (c) => Math.round(c.getBoundingClientRect().top)))
                    .size,
              ),
            );
          expect(legendLines).toEqual([1, 1]);
          await expect(page.getByTestId('server-trend-rx').locator('.srv-chart-legend')).toHaveText(
            'stahováníodesílání',
          );
          // Chart micro text: at least 11 px and 4.5:1.
          const chartText = await textContrast(page, '.srv-chart');
          expect(chartText.length).toBeGreaterThan(20);
          expect(chartText.filter((t) => t.fontSize < 11 || t.ratio < 4.5)).toEqual([]);
          const key = `${scenario}-${theme}-${w}`;
          contrast[key] = {
            min: chartText.reduce<TextContrast | null>(
              (min, t) => (!min || t.ratio < min.ratio ? t : min),
              null,
            ),
          };
          if (scenario === 'nas-crit') {
            const failedDisk = await textContrast(
              page,
              '[data-testid="server-nas-drive"][data-failed]',
            );
            expect(failedDisk.map((t) => t.text)).toContain('vyměňte disk');
            expect(failedDisk.filter((t) => t.ratio < 4.5)).toEqual([]);
            contrast[key].failedDisk = failedDisk;
          }
          // By-device layout: host section header has host name (not "Tento server" anymore)
          await expect(page.getByTestId('server-host-section').locator('h2').first()).toBeVisible();
          const disks = (await page.getByTestId('server-disks').boundingBox())!;
          const tilesBox = (await page.locator('.srv-tiles').boundingBox())!;
          const vmNote = (await page.getByTestId('server-vms-note').boundingBox())!;
          expect(Math.abs(disks.width - tilesBox.width)).toBeLessThanOrEqual(1);
          // The VM hint belongs to the host section (no guests section without Glances VMs).
          await expect(
            page.getByTestId('server-host-section').getByTestId('server-vms-note'),
          ).toBeVisible();
          if (w === 1440) expect(vmNote.height).toBeLessThan(30);
          if (w === 360) {
            await noSidewaysScroll(page);
            await expectChartLabelsToFit(page);
            const tile = page.getByTestId('server-tile-net');
            await expect(tile.getByText('před 24 h')).toBeVisible();
            await expect(tile.getByText('před 12 h')).toBeHidden();
            await expect(tile.getByText('teď')).toBeVisible();
            const [card, value] = await Promise.all([
              tile.boundingBox(),
              tile.locator('.srv-value').evaluate((el) => {
                const range = document.createRange();
                range.selectNodeContents(el);
                const { left, right } = range.getBoundingClientRect();
                return { left, right };
              }),
            ]);
            expect(value.left - card!.x).toBeGreaterThanOrEqual(12);
            expect(card!.x + card!.width - value.right).toBeGreaterThanOrEqual(12);
            const hero = (await page.getByTestId('server-hero').boundingBox())!;
            const nas = (await page.getByTestId('server-nas-section').boundingBox())!;
            const host = (await page.getByTestId('server-tile-cpu').boundingBox())!;
            // New stable order: hero < (devices-card) < host section < NAS section
            expect(hero.y + hero.height).toBeLessThan(host.y);
            expect(host.y + host.height).toBeLessThan(nas.y);
          }
          await page.screenshot({
            path: `${SCREENSHOT_DIR}/${scenario}-${theme}-${w}x${h}.png`,
            fullPage: true,
          });
        }
      }
    }
    mkdirSync(SCREENSHOT_DIR, { recursive: true });
    writeFileSync(`${SCREENSHOT_DIR}/contrast.json`, JSON.stringify(contrast, null, 2));
  });
});
