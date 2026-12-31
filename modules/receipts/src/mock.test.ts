import { expect, it } from 'vitest';
import { createMockReceiptsApi } from './mock.js';

const NOW = new Date(2026, 11, 30, 12, 0);

it('derives month summaries from its own records', async () => {
  const api = createMockReceiptsApi('full', NOW);
  const page = await api.receipts({});
  const december = page.months.find((m) => m.month === '2026-12')!;
  expect(december.count).toBe(6);
  expect(december.sum_h).toBe(20300 + 26400 + 218500 + 40400 + 249000 + 13400);
  expect(page.total).toBe(7);
});

it('pages without changing month totals', async () => {
  const api = createMockReceiptsApi('full', NOW);
  const first = await api.receipts({ page: 0, page_size: 2 });
  expect(first.rows).toHaveLength(2);
  expect(first.months[0]!.count).toBe(6);
  const second = await api.receipts({ page: 1, page_size: 2 });
  expect(second.rows[0]!.id).not.toBe(first.rows[0]!.id);
});

it('replaces omitted warranty fields with null, like the store', async () => {
  const api = createMockReceiptsApi('full', NOW);
  await api.saveWarranty({
    warranty_id: 'w-kettle',
    name: 'Rychlovarná konvice',
    until: '2028-12-23',
  });
  const row = (await api.warranties()).rows.find((w) => w.id === 'w-kettle')!;
  expect(row.price_h).toBeNull();
  expect(row.shop).toBeNull();
  expect(row.serial).toBeNull();
});

it('does not save a receipt until save is called', async () => {
  const api = createMockReceiptsApi('full', NOW);
  await api.upload(new Blob(['x']));
  await api.read(['staged-1'.padEnd(32, '0')]);
  expect((await api.receipts({})).total).toBe(7);
  await api.save({
    client_request_id: 'save-once',
    at: '2026-12-20T10:00:00Z',
    total_h: 8750,
    shop: 'Lidl',
    items: [],
  });
  expect((await api.receipts({})).total).toBe(8);
});
