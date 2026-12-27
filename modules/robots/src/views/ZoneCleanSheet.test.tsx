// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { createRobotsDemo } from '../demo.js';
import { demoVectorMap } from '../map/demo.js';
import { frameFor, toView, type Ring } from '../map/geometry.js';
import { buildRobot } from '../model.js';
import { ZoneCleanSheet, type ZoneCleanSheetProps } from './ZoneCleanSheet.js';

const demo = createRobotsDemo(0, 'zoneClean');
const robot = buildRobot(
  1,
  demo.bindings,
  (id) => (id ? demo.states[id] : undefined),
  demo.ws.robots[0],
);
const result = demoVectorMap(1, 0, 30_000, 'dok');
if (!result.available) throw new Error('Chybí testovací mapa.');
const map = result.map;
const frame = frameFor(map);
const [minX, minY] = map.bounds;
const start: Ring[number] = [minX + 2000, minY + 2000];
const end: Ring[number] = [start[0] + 1800, start[1] + 2400];

afterEach(cleanup);

function mount(options: Partial<ZoneCleanSheetProps> = {}) {
  const props: ZoneCleanSheetProps = {
    robot,
    map,
    rooms: robot.rooms,
    resolveBase: null,
    blockReason: null,
    onCall: vi.fn(async () => {}),
    onClose: vi.fn(),
    ...options,
  };
  const rendered = render(<ZoneCleanSheet {...props} />);
  const svg = screen.queryByTestId('zone-draw') as unknown as SVGSVGElement | null;
  if (svg) {
    Object.assign(svg, {
      setPointerCapture: vi.fn(),
      getScreenCTM: () => ({ inverse: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) }),
    });
  }
  return { ...rendered, ...props };
}

function pointer(type: string, point: Ring[number], target = screen.getByTestId('zone-draw')) {
  const [clientX, clientY] = toView(frame, ...point);
  const event = new MouseEvent(type, { bubbles: true, clientX, clientY });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  fireEvent(target, event);
}

function draw(to = end) {
  pointer('pointerdown', start);
  pointer('pointermove', to);
  pointer('pointerup', to);
}

it('shows map loading while the parent loads it', () => {
  mount({ map: null, loading: true });
  expect(screen.getByRole('status').textContent).toBe('Načítám mapu…');
  expect(screen.queryByTestId('zone-confirm')).toBeNull();
});

it('previews the rectangle and enables confirmation after pointerup without writing', () => {
  const { onCall } = mount();
  pointer('pointerdown', start);
  pointer('pointermove', end);
  expect(screen.getByTestId('zone-selection')).toBeTruthy();
  expect(screen.queryByTestId('zone-confirm')).toBeNull();
  pointer('pointerup', end);
  expect(screen.getByText('1,8 × 2,4 m')).toBeTruthy();
  expect((screen.getByTestId('zone-confirm') as HTMLButtonElement).disabled).toBe(false);
  expect(onCall).not.toHaveBeenCalled();
});

it('explains why a short side is invalid and resets to drawing', () => {
  const { onCall } = mount();
  draw([start[0] + 499, end[1]]);
  expect(screen.getByText(/Oblast je příliš malá/)).toBeTruthy();
  expect(screen.queryByTestId('zone-confirm')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Nakreslit znovu' }));
  expect(screen.queryByTestId('zone-selection')).toBeNull();
  expect(screen.queryByText(/Oblast je příliš malá/)).toBeNull();
  expect(onCall).not.toHaveBeenCalled();
});

it('confirms one write, locks the button until response and closes on success', async () => {
  let complete!: () => void;
  const onCall = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        complete = resolve;
      }),
  );
  const { onClose } = mount({ onCall });
  draw();
  const confirm = screen.getByTestId('zone-confirm') as HTMLButtonElement;
  fireEvent.click(confirm);
  expect(confirm.disabled).toBe(true);
  expect(confirm.textContent).toBe('Odesílám…');
  fireEvent.click(confirm);
  expect(onCall).toHaveBeenCalledExactlyOnceWith({
    service: 'roborock.set_vacuum_zoned_cleaning',
    entityId: robot.vacuum,
    data: { x1: start[0], y1: start[1], x2: end[0], y2: end[1], repeats: 1 },
    summary: 'Uklidit označené místo',
  });
  expect(onClose).not.toHaveBeenCalled();
  await act(async () => complete());
  expect(onClose).toHaveBeenCalledOnce();
});

it('displays errors inline and lets the user retry the same selection', async () => {
  const { onClose } = mount({
    onCall: vi.fn(async () => {
      throw new Error('Robot neodpovídá.');
    }),
  });
  draw();
  fireEvent.click(screen.getByTestId('zone-confirm'));
  expect((await screen.findByRole('alert')).textContent).toMatch(/Robot neodpovídá/);
  expect((screen.getByTestId('zone-confirm') as HTMLButtonElement).disabled).toBe(false);
  expect(onClose).not.toHaveBeenCalled();
});

it('discards a cancelled drag even after a later pointerup', () => {
  const { onCall } = mount();
  pointer('pointerdown', start);
  pointer('pointermove', end);
  pointer('pointercancel', end);
  pointer('pointerup', end);
  expect(screen.queryByTestId('zone-selection')).toBeNull();
  expect(screen.queryByTestId('zone-confirm')).toBeNull();
  expect(onCall).not.toHaveBeenCalled();
});

it('warns about a forbidden area without disabling the selection', () => {
  mount({
    map: {
      ...map,
      no_go: [[start[0], start[1], end[0], start[1], end[0], end[1], start[0], end[1]]],
    },
  });
  draw();
  expect(screen.getByText('Zakázanou část zóny robot vynechá.')).toBeTruthy();
  expect((screen.getByTestId('zone-confirm') as HTMLButtonElement).disabled).toBe(false);
});

it.each(['Robot se vrací do doku.', 'Jen pro čtení', 'Vektorová mapa není dostupná.'])(
  'shows the reason for disabling confirmation while the sheet is open: %s',
  (reason) => {
    const { rerender, onCall, onClose } = mount();
    draw();
    rerender(
      <ZoneCleanSheet
        {...{
          robot,
          map,
          rooms: robot.rooms,
          resolveBase: null,
          blockReason: reason,
          onCall,
          onClose,
        }}
      />,
    );
    const confirm = screen.getByTestId('zone-confirm') as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    expect(screen.getByText(reason)).toBeTruthy();
    fireEvent.click(confirm);
    expect(onCall).not.toHaveBeenCalled();
  },
);
