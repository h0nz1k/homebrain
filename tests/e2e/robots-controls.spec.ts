import { expect, test, type Locator } from '@playwright/test';

const VIEWPORTS = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'tablet-portrait', width: 800, height: 1280 },
  { name: 'tablet-landscape', width: 1280, height: 800 },
  { name: 'desktop', width: 1440, height: 900 },
] as const;

async function assertControlsLayout(controls: Locator) {
  const result = await controls.evaluate((root) => {
    const rootBox = root.getBoundingClientRect();
    const interactives = Array.from(
      root.querySelectorAll<HTMLElement>(
        'button, [role="radio"], a[href], input, select, [data-testid^="robots-room-"]',
      ),
    ).filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    const boxes = interactives.map((el) => el.getBoundingClientRect());
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!;
        const b = boxes[j]!;
        const overlap =
          a.left < b.right - 0.5 &&
          a.right > b.left + 0.5 &&
          a.top < b.bottom - 0.5 &&
          a.bottom > b.top + 0.5;
        if (overlap) return { ok: false as const, reason: 'overlap' };
      }
    }
    for (const b of boxes) {
      if (b.left < rootBox.left - 0.5 || b.right > rootBox.right + 0.5) {
        return { ok: false as const, reason: 'overflow' };
      }
    }
    return { ok: true as const };
  });
  expect(result.ok, result.ok ? '' : result.reason).toBe(true);
}

for (const theme of ['dark', 'light'] as const) {
  for (const vp of VIEWPORTS) {
    test(`pokročilé volby Kraken: bez překryvu (${vp.name}, ${theme})`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      const qs = theme === 'light' ? '?theme=light' : '';
      await page.goto(`/homebrain-roboti${qs}`);
      await expect(page.getByTestId('robots-vector-map')).toBeVisible();
      await page.getByRole('radio', { name: 'Pokročilé' }).click();
      await expect(page.getByRole('radiogroup', { name: 'Průchody' })).toBeVisible();
      const controls = page.getByTestId('robots-controls');
      await assertControlsLayout(controls);
      const minTap = await controls
        .locator('button')
        .evaluateAll((buttons) =>
          Math.min(...buttons.map((b) => b.getBoundingClientRect().height)),
        );
      expect(minTap).toBeGreaterThanOrEqual(43);
    });
  }
}

for (const theme of ['dark', 'light'] as const) {
  test(`čtyři režimy na 360 px: 2 × 2 bez ořezu, 44 px cíle (${theme})`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto(`/homebrain-roboti${theme === 'light' ? '?theme=light' : ''}`);
    const controls = page.getByTestId('robots-controls');
    const modes = controls.getByRole('radiogroup', { name: 'Režim' });
    await expect(modes.getByRole('radio')).toHaveCount(4);
    await modes.getByRole('radio', { name: 'Vysát, potom vytřít' }).click();
    await expect(page.getByTestId('robots-mode-help')).toHaveText(
      'Nejdřív vysaje všechny vybrané místnosti, pak je vytře.',
    );
    const boxes = await modes.locator('button').evaluateAll((buttons) =>
      buttons.map((b) => {
        const r = b.getBoundingClientRect();
        const label = b.querySelector('.rb-seg-opt-label') as HTMLElement;
        return {
          left: Math.round(r.left),
          top: Math.round(r.top),
          height: r.height,
          clipped: label.scrollWidth > label.clientWidth + 0.5,
          ellipsis: getComputedStyle(label).textOverflow === 'ellipsis',
        };
      }),
    );
    expect(new Set(boxes.map((b) => b.top)).size).toBe(2);
    expect(new Set(boxes.map((b) => b.left)).size).toBe(2);
    for (const b of boxes) {
      expect(b.height).toBeGreaterThanOrEqual(44);
      expect(b.clipped || b.ellipsis).toBe(false);
    }
    await assertControlsLayout(controls);
    // Robot 2 does not report the capability: three modes, no help line.
    await page.getByTestId('robots-floor-2').click();
    await expect(
      page.getByTestId('robots-controls').getByRole('radio', { name: 'Vysát, potom vytřít' }),
    ).toHaveCount(0);
  });
}

test('pamatuje pokročilé a průchody po reloadu (localStorage / user-data)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/homebrain-roboti');
  await expect(page.getByTestId('robots-vector-map')).toBeVisible();
  await page.getByRole('radio', { name: 'Pokročilé' }).click();
  await page.getByRole('radio', { name: '2×' }).click();
  await page.waitForFunction(() => {
    const raw = localStorage.getItem('homebrain.robots.ui');
    return raw?.includes('"advanced":true') && raw.includes('"passes":2');
  });
  await page.reload();
  await expect(page.getByTestId('robots-vector-map')).toBeVisible();
  await expect(
    page.getByTestId('robots-level-toggle').getByRole('radio', { name: 'Pokročilé' }),
  ).toHaveAttribute('aria-checked', 'true', { timeout: 15_000 });
  await expect(page.getByRole('radio', { name: '2×' })).toHaveAttribute('aria-checked', 'true', {
    timeout: 15_000,
  });
});

const ROOM_GRID_VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 800, height: 1280 },
  { width: 1280, height: 800 },
] as const;

async function assertRoomGrid(page: import('@playwright/test').Page) {
  const grid = page.locator('.rb-room-grid').first();
  await expect(grid).toBeVisible();
  const result = await grid.evaluate((el) => {
    const box = el.getBoundingClientRect();
    if (el.scrollWidth > el.clientWidth + 1) return { ok: false as const, reason: 'h-scroll' };
    const tiles = Array.from(
      el.querySelectorAll<HTMLElement>('[data-testid^="robots-room-"]'),
    ).filter((t) => t.getBoundingClientRect().width > 0);
    for (const t of tiles) {
      const r = t.getBoundingClientRect();
      if (r.right > box.right + 1 || r.left < box.left - 1)
        return { ok: false as const, reason: 'overflow' };
      const ico = t.querySelector('.rb-room-tile-ico');
      if (ico) {
        const ir = ico.getBoundingClientRect();
        if (ir.width < 24 || ir.height < 24) return { ok: false as const, reason: 'icon' };
      }
    }
    const rows = new Map<number, number[]>();
    for (const t of tiles) {
      const r = t.getBoundingClientRect();
      const key = Math.round(r.top);
      const row = rows.get(key) ?? [];
      row.push(r.width);
      rows.set(key, row);
    }
    for (const widths of rows.values()) {
      if (widths.length < 2) continue;
      const min = Math.min(...widths);
      const max = Math.max(...widths);
      if (max - min > 1) return { ok: false as const, reason: 'width-mismatch' };
    }
    return { ok: true as const };
  });
  expect(result.ok, result.ok ? '' : result.reason).toBe(true);
}

for (const vp of ROOM_GRID_VIEWPORTS) {
  test(`mřížka místností: stejná šířka dlaždic, bez přetékání (${vp.width}×${vp.height})`, async ({
    page,
  }) => {
    await page.setViewportSize(vp);
    await page.goto('/homebrain-roboti');
    await expect(page.getByTestId('robots-vector-map')).toBeVisible();
    await assertRoomGrid(page);
  });
}

test('ikony místností na dlaždici mají alespoň 24 px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/homebrain-roboti');
  await expect(page.getByTestId('robots-vector-map')).toBeVisible();
  const sizes = await page.locator('.rb-room-grid .rb-room-tile-ico').evaluateAll((nodes) =>
    nodes.map((el) => {
      const r = el.getBoundingClientRect();
      return { w: r.width, h: r.height };
    }),
  );
  expect(sizes.length).toBeGreaterThan(0);
  for (const { w, h } of sizes) {
    expect(w).toBeGreaterThanOrEqual(24);
    expect(h).toBeGreaterThanOrEqual(24);
  }
});

test('ikony pokročilých voleb mají alespoň 20×20 px (telefon)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/homebrain-roboti');
  await expect(page.getByTestId('robots-vector-map')).toBeVisible();
  await page.getByRole('radio', { name: 'Pokročilé' }).click();
  const controls = page.getByTestId('robots-controls');
  await controls.scrollIntoViewIfNeeded();
  const sizes = await controls.locator('.rb-ico-opt').evaluateAll((nodes) =>
    nodes.map((el) => {
      const r = el.getBoundingClientRect();
      return { w: r.width, h: r.height };
    }),
  );
  expect(sizes.length).toBeGreaterThan(0);
  for (const { w, h } of sizes) {
    expect(w).toBeGreaterThanOrEqual(20);
    expect(h).toBeGreaterThanOrEqual(20);
  }
});

test('Vysát, potom vytřít dvěma úklidy: fáze 1 bez sekvence, „Potom vytře“, zrušení (#277)', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/homebrain-roboti');
  await page.getByTestId('robots-floor-3').click();
  const controls = page.getByTestId('robots-controls');
  await page.getByTestId('robots-room-17').click();
  await controls.getByRole('radio', { name: 'Vysát, potom vytřít' }).click();
  await expect(page.getByTestId('robots-mode-help')).toHaveText(
    'Nejdřív vysaje všechny vybrané místnosti, pak je vytře. Spouští se jako dva úklidy.',
  );
  await expect(page.getByTestId('robots-two-phase')).toHaveCount(0);
  await page.getByTestId('robots-start').click();
  await page.getByTestId('robots-confirm-send').click();
  const notice = page.getByTestId('robots-two-phase');
  await expect(notice).toContainText('Potom vytře');
  const calls = () =>
    page.evaluate(
      () => (window as unknown as { __hbRobotCalls: Record<string, unknown>[] }).__hbRobotCalls,
    );
  const sent = await calls();
  // Phase 1 only: vacuum mode, then the rooms; never the vendor sequence command.
  expect(sent.map((call) => call.service_data as { option?: string; command?: string })).toEqual([
    { option: 'vacuum' },
    { command: 'app_segment_clean', params: [{ segments: [17], repeat: 1 }] },
  ]);
  await expect(page.getByText('Robot přepnutí režimu nepotvrzuje.')).toHaveCount(0);
  const cancel = notice.getByRole('button', { name: 'Zrušit vytírání' });
  expect((await cancel.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await cancel.click();
  await expect(notice).toHaveCount(0);
  expect((await calls()).at(-1)).toEqual({
    type: 'homebrain/robots/two_phase/cancel',
    slot: 3,
    reason: 'user',
  });
});

test('Vysát, potom vytřít dvěma úklidy: automatické zrušení s důvodem (#277)', async ({ page }) => {
  await page.goto('/homebrain-roboti?dvefaze=zruseno');
  await page.getByTestId('robots-floor-3').click();
  await expect(page.getByTestId('robots-two-phase-cancelled')).toHaveText(
    'Vytírání zrušeno – vysávání skončilo předčasně.',
  );
  await expect(page.getByTestId('robots-two-phase')).toHaveCount(0);
});
