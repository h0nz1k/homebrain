/** Draws and edits a single Roborock zone on the panel's loaded map, then confirms one write. */
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from 'react';
import { Button, Sheet } from '@homebrain/ui';
import { zoneCleanPlan, type ServiceCallPlan } from '../commands.js';
import {
  clipZonePoint,
  frameFor,
  fromView,
  MIN_ZONE_SIDE,
  moveZone,
  ringBox,
  screenToView,
  toView,
  zoneCorners,
  zoneDrawBounds,
  zoneFromCorners,
  zoneIntersectsNoGo,
  type Ring,
  type VectorMap,
  type ZoneRect,
} from '../map/geometry.js';
import type { RobotModel } from '../model.js';
import type { Room } from '../rooms.js';
import { VectorFloorPlan, type MarkerTone } from './VectorMap.js';

export interface ZoneCleanSheetProps {
  robot: RobotModel;
  map: VectorMap | null;
  rooms: Room[];
  resolveBase: ((path: string) => Promise<string>) | null;
  loading?: boolean;
  blockReason: string | null;
  onClose: () => void;
  /** Sends one plan after rechecking the live slot, access and availability. */
  onCall: (plan: ServiceCallPlan) => Promise<void>;
}

type Point = Ring[number];
type Gesture = {
  id: number;
  start: Point;
  edit: { zone: ZoneRect; corner: number | null } | null;
};

const metres = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 3 });
const ignoreToggle = () => {};

/** Apply one drag to the starting rectangle so clipping never accumulates or changes its size. */
function dragZone({ start, edit }: Gesture, point: Point, bounds: ZoneRect): ZoneRect {
  if (!edit) return zoneFromCorners(clipZonePoint(start, bounds), clipZonePoint(point, bounds));
  const [dx, dy] = [point[0] - start[0], point[1] - start[1]];
  if (edit.corner === null) return moveZone(edit.zone, [dx, dy], bounds);
  const corners = zoneCorners(edit.zone);
  const [x, y] = corners[edit.corner]!;
  return zoneFromCorners(
    corners[(edit.corner + 2) % corners.length]!,
    clipZonePoint([x + dx, y + dy], bounds),
  );
}

/** Keeps pointer edits local until the user confirms a complete, usable selection. */
export function ZoneCleanSheet({
  robot,
  map,
  rooms,
  resolveBase,
  loading,
  blockReason,
  onClose,
  onCall,
}: ZoneCleanSheetProps) {
  const [zone, setZone] = useState<ZoneRect | null>(null);
  const [draft, setDraft] = useState<ZoneRect | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const request = useRef(false);
  const gesture = useRef<Gesture | null>(null);
  const overlay = useRef<SVGSVGElement>(null);
  const helpId = useId();
  const reasonId = useId();

  // Match VectorFloorPlan's padding, rounding and SVG default xMidYMid meet.
  const frame = useMemo(() => map && frameFor(map, 120, robot.rotation), [map, robot.rotation]);
  const bounds = frame && map ? zoneDrawBounds(frame, map.bounds) : null;
  const viewWidth = Math.round(frame?.width ?? 0);
  const viewHeight = Math.round(frame?.height ?? 0);
  const [unitsPerPx, setUnitsPerPx] = useState(1);
  useEffect(() => {
    const svg = overlay.current;
    if (!svg || !viewWidth || !viewHeight) return;
    const measure = () => {
      const { width, height } = svg.getBoundingClientRect();
      const scale = Math.min(width / viewWidth, height / viewHeight);
      if (scale > 0) setUnitsPerPx(1 / scale);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(svg);
    return () => observer.disconnect();
  }, [viewWidth, viewHeight]);

  const selection = draft ?? zone;
  const width = zone ? zone[2] - zone[0] : 0;
  const height = zone ? zone[3] - zone[1] : 0;
  const valid = width >= MIN_ZONE_SIDE && height >= MIN_ZONE_SIDE;
  const drawValid =
    !selection ||
    (selection[2] - selection[0] >= MIN_ZONE_SIDE && selection[3] - selection[1] >= MIN_ZONE_SIDE);
  const corners =
    frame && selection ? zoneCorners(selection).map(([x, y]) => toView(frame, x, y)) : [];
  const rect = corners.length ? ringBox(corners) : null;
  const locked = sending || !map || !!blockReason;
  const noGo = !!(zone && width > 0 && height > 0 && map && zoneIntersectsNoGo(zone, map.no_go));
  const tone: MarkerTone =
    robot.status.tone === 'docked' || robot.status.tone === 'charging' ? 'docked' : 'idle';

  const mapPoint = (event: PointerEvent<SVGSVGElement>): Point | null => {
    const matrix = event.currentTarget.getScreenCTM()?.inverse();
    if (!frame || !matrix) return null;
    const point = fromView(frame, ...screenToView([event.clientX, event.clientY], matrix));
    return point.every(Number.isFinite) ? point : null;
  };
  const begin = (event: PointerEvent<SVGSVGElement>) => {
    if (!bounds || locked || request.current || gesture.current || event.button !== 0) return;
    const point = mapPoint(event);
    if (!point) return;
    const target = event.target as SVGElement;
    const corner = target.dataset.zoneCorner;
    const edit =
      zone && (corner !== undefined || target.hasAttribute('data-zone-move'))
        ? { zone, corner: corner === undefined ? null : Number(corner) }
        : null;
    if (!edit && zone) return;
    const next = { id: event.pointerId, start: point, edit };
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = next;
    setDraft(dragZone(next, point, bounds));
  };
  const move = (event: PointerEvent<SVGSVGElement>) => {
    const active = gesture.current;
    if (!bounds || locked || active?.id !== event.pointerId) return;
    const point = mapPoint(event);
    if (point) setDraft(dragZone(active, point, bounds));
  };
  const end = (event: PointerEvent<SVGSVGElement>, commit: boolean) => {
    const active = gesture.current;
    if (active?.id !== event.pointerId) return;
    gesture.current = null;
    setDraft(null);
    const point = commit && !locked ? mapPoint(event) : null;
    if (point && bounds) {
      setZone(dragZone(active, point, bounds));
      setError(null);
    }
  };
  const submit = async () => {
    if (!map || !zone || !valid || locked || gesture.current || request.current) return;
    request.current = true;
    setSending(true);
    setError(null);
    try {
      await onCall(zoneCleanPlan(robot.vacuum, zone));
      onClose();
    } catch (failure) {
      const detail = failure instanceof Error && failure.message ? ` ${failure.message}` : '';
      setError(`Úklid zóny se nepodařilo spustit.${detail}`);
    } finally {
      request.current = false;
      setSending(false);
    }
  };

  return (
    <Sheet
      title="Uklídit zónu"
      closeLabel="Zavřít výběr zóny"
      onClose={() => !request.current && onClose()}
      data-testid="robots-zone-clean"
      describedBy={helpId}
    >
      <div className="rb-zone" tabIndex={-1} data-autofocus>
        <p id={helpId}>
          {zone
            ? 'Oblast posunete tahem uvnitř a upravíte tahem za rohy.'
            : 'Tahem po mapě vyznačte obdélník.'}
        </p>
        <div className="rb-zone-stage">
          {map && frame ? (
            <div
              className="rb-zone-map"
              style={{ '--rb-zone-ratio': viewWidth / viewHeight } as CSSProperties}
            >
              <div className="rb-zone-base">
                <VectorFloorPlan
                  map={map}
                  rooms={rooms}
                  selected={[]}
                  onToggle={ignoreToggle}
                  tone={tone}
                  rotation={robot.rotation}
                  resolveBase={resolveBase}
                  label={`Mapa – ${robot.floor || robot.name}`}
                />
              </div>
              <svg
                ref={overlay}
                className="rb-zone-overlay"
                data-testid="zone-draw"
                data-selected={zone !== null || undefined}
                data-locked={locked || undefined}
                viewBox={`0 0 ${viewWidth} ${viewHeight}`}
                preserveAspectRatio="xMidYMid meet"
                aria-hidden="true"
                onPointerDown={begin}
                onPointerMove={move}
                onPointerUp={(event) => end(event, true)}
                onPointerCancel={(event) => end(event, false)}
                onLostPointerCapture={(event) => end(event, false)}
              >
                {rect && (
                  <g data-invalid={!drawValid || undefined}>
                    <rect
                      data-testid="zone-selection"
                      data-zone-move=""
                      className="rb-zone-selection"
                      x={rect.x}
                      y={rect.y}
                      width={rect.w}
                      height={rect.h}
                    />
                    {zone &&
                      corners.map(([x, y], i) => {
                        const insetX = Math.min(10 * unitsPerPx, rect.w / 3);
                        const insetY = Math.min(10 * unitsPerPx, rect.h / 3);
                        const left = x === rect.x;
                        const top = y === rect.y;
                        const size = 44 * unitsPerPx;
                        return (
                          <g key={i}>
                            <circle className="rb-zone-knob" cx={x} cy={y} r={5 * unitsPerPx} />
                            <rect
                              className="rb-zone-handle"
                              data-zone-corner={i}
                              data-diagonal={left === top ? 'nwse' : 'nesw'}
                              x={x + (left ? insetX - size : -insetX)}
                              y={y + (top ? insetY - size : -insetY)}
                              width={size}
                              height={size}
                            />
                          </g>
                        );
                      })}
                  </g>
                )}
              </svg>
            </div>
          ) : (
            <p className="rb-zone-map-status" role="status">
              {loading ? 'Načítám mapu…' : 'Vektorová mapa není dostupná.'}
            </p>
          )}
        </div>
        <div className="rb-zone-feedback" aria-live="polite">
          {zone && (
            <p className="rb-zone-size">
              {metres.format(width / 1000)} × {metres.format(height / 1000)} m
            </p>
          )}
          {zone && !valid && (
            <p className="rb-zone-warning">Oblast je příliš malá. Minimum je 0,5 × 0,5 m.</p>
          )}
          {noGo && <p>Zakázanou část zóny robot vynechá.</p>}
        </div>
        {map && blockReason && <p id={reasonId}>{blockReason}</p>}
        {error && (
          <p className="rb-zone-error" role="alert">
            {error}
          </p>
        )}
        <div className="rb-zone-actions">
          {zone && (
            <Button
              disabled={sending || !!draft}
              onClick={() => {
                setZone(null);
                setError(null);
              }}
            >
              Nakreslit znovu
            </Button>
          )}
          {((zone && valid) || sending) && (
            <Button
              variant="primary"
              contrast="high"
              data-testid="zone-confirm"
              disabled={locked || !!draft}
              loading={sending}
              aria-describedby={blockReason ? reasonId : undefined}
              onClick={() => void submit()}
            >
              {sending ? 'Odesílám…' : 'Spustit úklid zóny'}
            </Button>
          )}
        </div>
      </div>
    </Sheet>
  );
}
