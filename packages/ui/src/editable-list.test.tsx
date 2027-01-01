// @vitest-environment jsdom
import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  EditableList,
  type EditableListCapabilities,
  type EditableListItem,
} from './editable-list.js';
import { moveListItem } from './reorder.js';

const seed: EditableListItem[] = [
  { uid: 'a', summary: 'Mléko', done: false },
  { uid: 'b', summary: 'Chléb bez lepku', done: false },
  { uid: 'c', summary: 'Banány', done: false },
  { uid: 'd', summary: 'Máslo', done: true },
];
const button = (name: string) => screen.getByRole('button', { name, exact: true });
const openNames = () =>
  [...document.querySelectorAll('li:not([data-done]) .hb-editable-list-name')].map(
    (el) => el.textContent,
  );
const renameInput = () =>
  screen.getByRole('textbox', { name: 'Upravit položku' }) as HTMLInputElement;

function setup({
  failedSave = false,
  capabilities = ['edit', 'remove', 'reorder', 'clear'],
}: {
  failedSave?: boolean;
  capabilities?: Array<keyof EditableListCapabilities>;
} = {}) {
  const update = vi.fn<(uid: string, patch: { summary?: string; done?: boolean }) => void>();
  const move = vi.fn<(uid: string, previousUid: string | null) => void>();
  let seq = 0;
  function Demo() {
    const [items, setItems] = useState(seed);
    const all: EditableListCapabilities = {
      edit: true,
      remove: async (uid) => {
        setItems((current) => current.filter((item) => item.uid !== uid));
        return true;
      },
      reorder: async (uid, previousUid) => {
        move(uid, previousUid);
        setItems((current) => moveListItem(current, uid, previousUid));
        return true;
      },
      clear: async () => {
        setItems((current) => current.filter((item) => !item.done));
        return true;
      },
    };
    return (
      <EditableList
        items={items}
        capabilities={Object.fromEntries(capabilities.map((name) => [name, all[name]]))}
        handlers={{
          onAdd: async (summary) => {
            const item = { uid: `new-${++seq}`, summary, done: false };
            setItems((current) => [...current, item]);
            return item;
          },
          onUpdate: async (uid, patch) => {
            update(uid, patch);
            if (failedSave) return false;
            setItems((current) =>
              current.map((item) => (item.uid === uid ? { ...item, ...patch } : item)),
            );
            return true;
          },
        }}
      />
    );
  }
  render(<Demo />);
  return { update, move };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('adds, ticks, edits and deletes an item with undo', async () => {
  setup();
  const input = screen.getByRole('textbox', { name: 'Přidat položku' });
  fireEvent.change(input, { target: { value: 'Čaj' } });
  fireEvent.submit(input.closest('form')!);
  await screen.findByRole('button', { name: 'Čaj' });
  fireEvent.click(screen.getByRole('checkbox', { name: 'Hotovo: Čaj' }));
  await screen.findByText('Hotovo (2)');
  fireEvent.click(button('Mléko'));
  fireEvent.change(renameInput(), { target: { value: 'Mléko 1 l' } });
  fireEvent.click(button('Uložit'));
  await screen.findByRole('button', { name: 'Mléko 1 l' });
  fireEvent.click(button('Smazat Banány'));
  fireEvent.click(await screen.findByRole('button', { name: 'Vrátit' }));
  await screen.findByRole('button', { name: 'Banány' });
});

it.each([
  ['edit', 'Mléko'],
  ['remove', 'Smazat Mléko'],
  ['reorder', 'Posunout Mléko'],
  ['clear', 'Vymazat hotové'],
] as const)('shows the %s action only when enabled', (capability, label) => {
  setup({ capabilities: [capability] });
  fireEvent.click(screen.getByText('Hotovo (1)'));
  expect(button(label)).toBeTruthy();
  cleanup();
  setup({ capabilities: [] });
  fireEvent.click(screen.getByText('Hotovo (1)'));
  expect(screen.queryByRole('button', { name: label, exact: true })).toBeNull();
  expect(screen.getByRole('checkbox', { name: 'Hotovo: Mléko' })).toBeTruthy();
  expect(button('Přidat')).toBeTruthy();
});

it('keeps the draft and shows a row error when save fails', async () => {
  const { update } = setup({ failedSave: true });
  fireEvent.click(button('Mléko'));
  fireEvent.change(renameInput(), { target: { value: 'Mléko 1 l' } });
  fireEvent.click(button('Uložit'));
  const alert = await screen.findByRole('alert');
  expect(alert.closest('li')?.dataset.listUid).toBe('a');
  expect(renameInput().value).toBe('Mléko 1 l');
  expect(update).toHaveBeenCalledWith('a', { summary: 'Mléko 1 l' });
  fireEvent.click(button('Zrušit'));
  expect(button('Mléko')).toBeTruthy();
});

it('restores in manual order even when deleted in A–Z, and restores a completed item as done', async () => {
  const { move, update } = setup();
  fireEvent.click(button('A–Z'));
  fireEvent.click(button('Smazat Banány'));
  fireEvent.click(await screen.findByRole('button', { name: 'Vrátit' }));
  await waitFor(() => expect(move).toHaveBeenCalledWith('new-1', 'b'));
  fireEvent.click(button('Ručně'));
  expect(openNames()).toEqual(['Mléko', 'Chléb bez lepku', 'Banány']);

  fireEvent.click(screen.getByText('Hotovo (1)'));
  fireEvent.click(button('Smazat Máslo'));
  fireEvent.click(await screen.findByRole('button', { name: 'Vrátit' }));
  await waitFor(() => expect(update).toHaveBeenCalledWith('new-2', { done: true }));
  expect(document.querySelector('[data-list-uid="new-2"]')?.hasAttribute('data-done')).toBe(true);
});

it('undo expires at ten seconds', async () => {
  vi.useFakeTimers();
  setup({ capabilities: ['remove'] });
  await act(async () => fireEvent.click(button('Smazat Banány')));
  act(() => vi.advanceTimersByTime(9999));
  expect(button('Vrátit')).toBeTruthy();
  act(() => vi.advanceTimersByTime(1));
  expect(screen.queryByRole('button', { name: 'Vrátit' })).toBeNull();
});

it('keeps the editing row mounted when a refresh moves it or omits it', () => {
  const handlers = { onAdd: vi.fn(), onUpdate: vi.fn() };
  const capabilities = { edit: true };
  const { rerender } = render(
    <EditableList items={seed} handlers={handlers} capabilities={capabilities} />,
  );
  fireEvent.click(button('Mléko'));
  const input = renameInput();
  fireEvent.change(input, { target: { value: 'Rozepsaný název' } });
  rerender(
    <EditableList
      items={[...seed.slice(1), { ...seed[0]!, summary: 'Jiné', done: true }]}
      handlers={handlers}
      capabilities={capabilities}
    />,
  );
  expect(renameInput()).toBe(input);
  expect(input.value).toBe('Rozepsaný název');
  expect(input.closest('li')?.hasAttribute('data-done')).toBe(false);
  rerender(<EditableList items={seed.slice(1)} handlers={handlers} capabilities={capabilities} />);
  expect(renameInput()).toBe(input);
  fireEvent.click(button('Zrušit'));
  expect(screen.queryByRole('button', { name: 'Mléko' })).toBeNull();
});

it('sorts Czech names and numerals in A–Z and keeps the stored order in manual mode', () => {
  const items = ['chata', 'cukr', 'čaj', 'hora', 'položka 10', 'položka 2'].map((summary) => ({
    uid: summary,
    summary,
    done: false,
  }));
  render(
    <EditableList
      items={items}
      handlers={{ onAdd: vi.fn(), onUpdate: vi.fn() }}
      capabilities={{ reorder: vi.fn() }}
    />,
  );
  fireEvent.click(button('A–Z'));
  expect(openNames()).toEqual(['cukr', 'čaj', 'hora', 'chata', 'položka 2', 'položka 10']);
  expect(screen.queryByRole('button', { name: 'Posunout cukr' })).toBeNull();
  fireEvent.click(button('Ručně'));
  expect(openNames()).toEqual(items.map((item) => item.summary));
});

it('offers keyboard nudges, cancels drags and holds the measured rows through a refresh', async () => {
  const reorder = vi.fn(async () => true);
  const props = { handlers: { onAdd: vi.fn(), onUpdate: vi.fn() }, capabilities: { reorder } };
  const { rerender } = render(<EditableList items={seed} {...props} />);
  const handle = button('Posunout Mléko');
  handle.setPointerCapture = vi.fn();
  const pointer = { pointerId: 1, clientY: 10 };
  fireEvent.pointerDown(handle, pointer);
  fireEvent.pointerUp(handle, pointer);
  fireEvent.click(handle, { detail: 1 });
  expect(button('Posunout dolů')).toBeTruthy();
  fireEvent.click(handle, { detail: 0 });
  expect(screen.queryByRole('button', { name: 'Posunout dolů' })).toBeNull();
  fireEvent.keyDown(handle, { key: 'ArrowDown' });
  await waitFor(() => expect(reorder).toHaveBeenLastCalledWith('a', 'b'));
  await waitFor(() => expect((handle as HTMLButtonElement).disabled).toBe(false));

  document.querySelectorAll<HTMLElement>('[data-list-uid]').forEach((row, index) => {
    row.getBoundingClientRect = () => new DOMRect(0, index * 50, 200, 44);
  });
  const drag = () => {
    fireEvent.pointerDown(handle, pointer);
    fireEvent.pointerMove(handle, { ...pointer, clientY: 65 });
    expect(handle.closest('li')?.hasAttribute('data-held')).toBe(true);
  };
  drag();
  fireEvent.pointerCancel(handle, pointer);
  expect(handle.closest('li')?.hasAttribute('data-held')).toBe(false);
  expect(reorder).toHaveBeenCalledTimes(1);

  drag();
  rerender(
    <EditableList items={[seed[2]!, seed[1]!, { ...seed[0]!, summary: 'Jiné' }]} {...props} />,
  );
  expect(button('Posunout Mléko')).toBe(handle);
  fireEvent.pointerUp(handle, { ...pointer, clientY: 65 });
  await waitFor(() => expect(reorder).toHaveBeenCalledTimes(2));
  expect(reorder).toHaveBeenLastCalledWith('a', 'b');
  await screen.findByRole('button', { name: 'Posunout Jiné' });
});

it('clears only after confirmation', async () => {
  setup({ capabilities: ['clear'] });
  fireEvent.click(screen.getByText('Hotovo (1)'));
  fireEvent.click(button('Vymazat hotové'));
  fireEvent.click(button('Zrušit'));
  expect(screen.getByText('Hotovo (1)')).toBeTruthy();
  fireEvent.click(button('Vymazat hotové'));
  fireEvent.click(button('Vymazat'));
  await waitFor(() => expect(screen.queryByText('Hotovo (1)')).toBeNull());
});
