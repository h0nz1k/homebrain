import { expect, type Locator, type Page } from '@playwright/test';

const list = (root: Locator) => root.locator('.hb-editable-list-items').first();
const names = (root: Locator) => list(root).locator('.hb-editable-list-name');

/** Start a real drag without releasing the pointer, so callers can inspect the held state. */
async function holdFirstRow(page: Page, root: Locator) {
  const rows = list(root).getByTestId('editable-list-item');
  const handle = rows.first().getByRole('button', { name: /^Posunout/ });
  await handle.scrollIntoViewIfNeeded();
  await rows.nth(1).scrollIntoViewIfNeeded();
  const grip = (await handle.boundingBox())!;
  const first = (await rows.first().boundingBox())!;
  const second = (await rows.nth(1).boundingBox())!;
  const x = grip.x + grip.width / 2;
  const y = grip.y + grip.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  const travel = Math.max(
    second.y - first.y,
    second.y + second.height / 2 - (first.y + first.height) + 8,
  );
  await page.mouse.move(x, y + travel, { steps: 8 });
  await expect(list(root)).toHaveAttribute('data-sorting', 'held');
}

/** Check the shared list and the document for overflow and the interactive targets for size. */
export async function expectListLayout(root: Locator) {
  const result = await root.locator('.hb-editable-list-edit-root').evaluate((el) => {
    const controls = el.querySelectorAll<HTMLElement>(
      'button, input:not([type="checkbox"]), label.hb-editable-list-check, summary, [role="button"]',
    );
    return {
      overflow: Math.max(
        el.scrollWidth - el.clientWidth,
        document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
      tooSmall: Array.from(controls)
        .filter((control) => control.getClientRects().length > 0)
        .filter(
          (control) =>
            control.getBoundingClientRect().height + 0.1 < 44 ||
            control.getBoundingClientRect().width + 0.1 < 44,
        )
        .map((control) => control.getAttribute('aria-label') ?? control.textContent),
    };
  });
  expect(result.overflow).toBeLessThanOrEqual(0);
  expect(result.tooSmall).toEqual([]);
}

/** Run the same mutation sequence on either presentation of the list. */
export async function editShoppingList(
  page: Page,
  root: Locator,
  capture?: (state: string) => Promise<void>,
) {
  const open = names(root);
  await expect(open.first()).toBeVisible();
  const original = await open.first().getAttribute('aria-label');
  const second = await open.nth(1).getAttribute('aria-label');
  const renamed = 'Čaj na snídani';
  await expectListLayout(root);
  await capture?.('normal');
  await root.getByRole('button', { name: original!, exact: true }).click();
  await root.getByRole('textbox', { name: 'Upravit položku' }).fill(renamed);
  await expectListLayout(root);
  await capture?.('editing');
  await root.getByRole('button', { name: 'Uložit', exact: true }).click();
  await expect(open.first()).toHaveAttribute('aria-label', renamed);
  await holdFirstRow(page, root);
  await capture?.('dragging');
  await page.mouse.up();
  await expect(open.first()).toHaveAttribute('aria-label', second!);
  await expect(open.nth(1)).toHaveAttribute('aria-label', renamed);
  await root.getByRole('button', { name: `Smazat ${renamed}`, exact: true }).click();
  await expect(root.getByRole('button', { name: renamed, exact: true })).toHaveCount(0);
  const undo = root.getByRole('button', { name: 'Vrátit', exact: true });
  await expect(undo).toBeVisible();
  await capture?.('deleted');
  await undo.click();
  await expect(open.nth(1)).toHaveAttribute('aria-label', renamed);
  await root.getByTestId('editable-list-input').fill('Hrušky');
  await root.getByTestId('editable-list-add').click();
  await root.getByRole('checkbox', { name: 'Koupeno: Hrušky' }).click();
  await root.getByText(/^Koupeno \(\d+\)$/).click();
  await expect(root.getByRole('checkbox', { name: 'Vrátit Hrušky' })).toBeChecked();
  await root.getByRole('button', { name: 'Vymazat koupené' }).click();
  await root.getByRole('button', { name: 'Vymazat', exact: true }).click();
  await expect(root.getByText(/^Koupeno \(\d+\)$/)).toHaveCount(0);
  await expectListLayout(root);
}

/** Open the sticky list or its mobile sheet with the current viewport. */
export async function shoppingListRoot(page: Page) {
  const panel = page.getByTestId('sp-panel');
  if (await page.getByTestId('sp-bar').isVisible()) {
    await page.getByTestId('sp-bar').click();
    return page.getByTestId('sp-sheet');
  }
  await expect(panel).toBeVisible();
  return panel;
}
