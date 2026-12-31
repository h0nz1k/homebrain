/**
 * Photo of a receipt or warranty paper next to its data (#296): zoom buttons, drag or scroll
 * to pan, 1–4 pages to switch between, optional remove/add, and a full-screen viewer.
 *
 * It only shows pictures it is given (local previews or signed URLs). A failed image calls
 * `onError`, so the owner can ask for fresh signed URLs (they expire after five minutes). It
 * does not upload, read or highlight lines: the reader returns no line positions.
 */
import { Icon } from '@homebrain/ui';
import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { RcIcon } from './icons.js';
import { Overlay } from './Overlay.js';

export interface ShownPhoto {
  key: string;
  url: string;
  /** New, unsaved photo: may be removed. Stored photos stay. */
  removable?: boolean;
}

const ZOOMS = [1, 1.5, 2, 3, 4] as const;

/** Zoomable picture; scroll (touch, wheel, keys) or drag with a mouse to pan. */
function Zoomable({
  url,
  label,
  onError,
  zoomButtons,
  onExpand,
}: {
  url: string;
  label: string;
  onError?: () => void;
  zoomButtons: boolean;
  onExpand?: () => void;
}) {
  const [zoom, setZoom] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);

  const setLevel = (next: number) => {
    const el = box.current;
    const level = Math.max(0, Math.min(ZOOMS.length - 1, next));
    if (el) {
      // keep the centre of the view in place while zooming
      const ratio = ZOOMS[level]! / ZOOMS[zoom]!;
      const cx = el.scrollLeft + el.clientWidth / 2;
      const cy = el.scrollTop + el.clientHeight / 2;
      requestAnimationFrame(() => {
        el.scrollLeft = cx * ratio - el.clientWidth / 2;
        el.scrollTop = cy * ratio - el.clientHeight / 2;
      });
    }
    setZoom(level);
  };

  const down = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'mouse' || event.button !== 0 || !box.current) return;
    drag.current = {
      x: event.clientX,
      y: event.clientY,
      left: box.current.scrollLeft,
      top: box.current.scrollTop,
    };
    box.current.setPointerCapture?.(event.pointerId);
  };
  const move = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (!start || !box.current) return;
    box.current.scrollLeft = start.left - (event.clientX - start.x);
    box.current.scrollTop = start.top - (event.clientY - start.y);
  };
  const up = () => {
    drag.current = null;
  };

  return (
    <>
      <div
        ref={box}
        className="rc-zoom"
        data-zoomed={zoom > 0 || undefined}
        tabIndex={0}
        role="group"
        aria-label={label}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      >
        <img
          src={url}
          alt={label}
          draggable={false}
          style={{ width: `calc(${ZOOMS[zoom]! * 100}% - 32px)` }}
          onError={onError}
        />
      </div>
      <div className="rc-zoom-tools" data-zoom-buttons={zoomButtons || undefined}>
        {zoomButtons && (
          <>
            <button
              type="button"
              aria-label="Oddálit"
              disabled={zoom === 0}
              onClick={() => setLevel(zoom - 1)}
            >
              <Icon name="minus" size={20} />
            </button>
            <button
              type="button"
              aria-label="Přiblížit"
              disabled={zoom === ZOOMS.length - 1}
              onClick={() => setLevel(zoom + 1)}
            >
              <Icon name="plus" size={20} />
            </button>
          </>
        )}
        {onExpand && (
          <button
            type="button"
            className="rc-zoom-expand"
            aria-label="Fotka na celou obrazovku"
            onClick={onExpand}
          >
            <RcIcon name="expand" size={20} />
          </button>
        )}
      </div>
    </>
  );
}

/**
 * Photo column of the review and warranty forms. `viewer`/`onViewer` let the sheet header
 * open the same full-screen viewer on phones.
 */
export function PhotoPane({
  photos,
  label,
  onError,
  onRemove,
  onAdd,
  viewer,
  onViewer,
}: {
  photos: ShownPhoto[];
  label: string;
  onError?: () => void;
  onRemove?: (key: string) => void;
  onAdd?: () => void;
  viewer: boolean;
  onViewer: (open: boolean) => void;
}) {
  const [index, setIndex] = useState(0);
  const current = Math.min(index, photos.length - 1);
  const photo = photos[current];
  if (!photo) return null;
  const many = photos.length > 1;
  const pageLabel = (i: number) => (many ? `${label} ${i + 1}` : label);
  return (
    <div className="rc-photo" data-testid="rc-photo">
      <Zoomable
        key={photo.key}
        url={photo.url}
        label={pageLabel(current)}
        onError={onError}
        zoomButtons
        onExpand={() => onViewer(true)}
      />
      {(many || onAdd || photo.removable) && (
        <div className="rc-pages" role="group" aria-label="Fotky">
          {photos.map((entry, i) => (
            <span className="rc-page-pick" key={entry.key}>
              <button
                type="button"
                className="rc-thumb"
                aria-label={`Fotka ${i + 1}`}
                aria-pressed={i === current}
                onClick={() => setIndex(i)}
              >
                <img src={entry.url} alt="" onError={onError} />
              </button>
              {entry.removable && onRemove && (
                <button
                  type="button"
                  className="rc-thumb-x"
                  aria-label={`Odebrat fotku ${i + 1}`}
                  onClick={() => {
                    onRemove(entry.key);
                    if (i <= current) setIndex(Math.max(0, current - 1));
                  }}
                >
                  <Icon name="close" size={16} />
                </button>
              )}
            </span>
          ))}
          {onAdd && photos.length < 4 && (
            <button
              type="button"
              className="rc-thumb rc-thumb-add"
              aria-label="Přidat fotku"
              onClick={onAdd}
            >
              <Icon name="plus" size={20} />
            </button>
          )}
        </div>
      )}
      <PhotoViewer
        photos={photos}
        index={current}
        onIndex={setIndex}
        open={viewer}
        onClose={() => onViewer(false)}
        label={label}
        onError={onError}
      />
    </div>
  );
}

/** Full-screen photo with zoom and page switching (review, receipt and warranty detail). */
export function PhotoViewer({
  photos,
  index,
  onIndex,
  open,
  onClose,
  label,
  onError,
}: {
  photos: ShownPhoto[];
  index: number;
  onIndex: (index: number) => void;
  open: boolean;
  onClose: () => void;
  label: string;
  onError?: () => void;
}) {
  const current = Math.max(0, Math.min(index, photos.length - 1));
  const photo = photos[current];
  const many = photos.length > 1;
  return (
    <Overlay open={open && !!photo} title={label} onClose={onClose}>
      {photo && (
        <div className="rc-viewer" data-testid="rc-viewer">
          <Zoomable
            key={`v-${photo.key}`}
            url={photo.url}
            label={many ? `${label} ${current + 1}` : label}
            onError={onError}
            zoomButtons
          />
          {many && (
            <div className="rc-pages rc-viewer-pages" role="group" aria-label="Fotky">
              {photos.map((entry, i) => (
                <button
                  type="button"
                  key={entry.key}
                  className="rc-thumb"
                  aria-label={`Fotka ${i + 1}`}
                  aria-pressed={i === current}
                  onClick={() => onIndex(i)}
                >
                  <img src={entry.url} alt="" onError={onError} />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </Overlay>
  );
}
