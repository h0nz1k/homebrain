import { useId } from 'react';

/**
 * Shared 0–5 star rating (issue #273): one star shape and one colour (`--hb-rating-*` tokens) for
 * every catalogue module (wine, coffee). `Rating` only displays, `RatingInput` only picks a value
 * and reports it; saving, messages and the stored range stay in the module. Neither knows the
 * data model, so recipes or other lists can adopt them without changes here.
 */

/** Rounded five-point star on a 24 × 24 grid (the wine card star, the standard look). */
export const RATING_STAR_PATH =
  'M12 2.8l2.85 5.78 6.38.93-4.62 4.5 1.09 6.35L12 17.36l-5.7 3 1.09-6.35-4.62-4.5 6.38-.93z';

const numberFormat = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 1 });

/** Czech number for a rating: `4,5`, `3`, `0` (one decimal at most). */
export function formatRating(value: number): string {
  return numberFormat.format(value);
}

/** Nearest half star, clamped to 0–5 (what the stars draw; the number keeps the real value). */
export function roundRating(value: number): number {
  return Math.max(0, Math.min(5, Math.round(value * 2) / 2));
}

/** Accessible name used by every rating: `Hodnocení 4,5 z 5`. */
export function ratingLabel(value: number): string {
  return `Hodnocení ${formatRating(value)} z 5`;
}

type StarKind = 'full' | 'half' | 'empty';

function starKind(value: number, n: number): StarKind {
  return value >= n ? 'full' : value >= n - 0.5 ? 'half' : 'empty';
}

/**
 * One star: outline for the scale, fill for the share. The half fill is a nested viewport over
 * the left 12 px, so it needs no clipPath id and stays sharp at any size.
 */
function Star({ kind }: { kind: StarKind }) {
  return (
    <svg
      className="hb-rating-star"
      data-kind={kind}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path className="hb-rating-star-o" d={RATING_STAR_PATH} />
      {kind === 'full' && <path className="hb-rating-star-f" d={RATING_STAR_PATH} />}
      {kind === 'half' && (
        <svg width="12" height="24" viewBox="0 0 12 24" overflow="hidden">
          <path className="hb-rating-star-f" d={RATING_STAR_PATH} />
        </svg>
      )}
    </svg>
  );
}

export interface RatingProps {
  /** 0–5; `null`/`undefined` = not rated (renders `emptyText` or nothing). */
  value: number | null | undefined;
  /** `card` (15 px stars, lists and cards) or `detail` (22 px stars, detail header). */
  size?: 'card' | 'detail';
  /** `stars` = five stars; `compact` = one star + number for dense rows (tables, imports). */
  variant?: 'stars' | 'compact';
  /** Show the number next to the five stars (`compact` always shows it). */
  showValue?: boolean;
  /** Text for a missing rating, e.g. `Bez hodnocení`; default renders nothing. */
  emptyText?: string;
  className?: string;
  id?: string;
  'data-testid'?: string;
}

/**
 * Read-only rating. Stars round to the nearest half; the number shows the real value with a
 * Czech comma. Exposed as one `role="img"` named `Hodnocení 4,5 z 5`, the parts are hidden.
 */
export function Rating({
  value,
  size = 'card',
  variant = 'stars',
  showValue = false,
  emptyText,
  className,
  id,
  'data-testid': testId,
}: RatingProps) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return emptyText ? (
      <span className={['hb-rating-none', className].filter(Boolean).join(' ')} id={id}>
        {emptyText}
      </span>
    ) : null;
  }
  const real = Math.max(0, Math.min(5, value));
  const stars = roundRating(real);
  const compact = variant === 'compact';
  return (
    <span
      className={['hb-rating', className].filter(Boolean).join(' ')}
      role="img"
      aria-label={ratingLabel(real)}
      data-size={size}
      data-variant={variant}
      data-value={stars}
      id={id}
      data-testid={testId}
    >
      <span className="hb-rating-stars" aria-hidden="true">
        {compact ? (
          <Star kind="full" />
        ) : (
          [1, 2, 3, 4, 5].map((n) => <Star key={n} kind={starKind(stars, n)} />)
        )}
      </span>
      {(compact || showValue) && (
        <span className="hb-rating-num" aria-hidden="true">
          {formatRating(real)}
        </span>
      )}
    </span>
  );
}

export interface RatingInputProps {
  /** Stored value 0–5 in half steps; `null` = not rated. */
  value: number | null;
  /** Called with the next value (whole star, half less, or `null` for Smazat). */
  onChange: (next: number | null) => void;
  /** Group name for screen readers (default `Hodnocení`). */
  label?: string;
  disabled?: boolean;
  /** A save is in flight: buttons are blocked and the group is `aria-busy`. */
  busy?: boolean;
  id?: string;
  /** Test id of the group; buttons get `<id>-1…5` and `<id>-clear`. */
  'data-testid'?: string;
}

/**
 * Rating picker: five ≥ 44 px star buttons. Tapping a star sets that many whole stars, tapping the
 * current value lowers it by half a star (4 → 3,5), `Smazat` clears it. The group description
 * says the current value (`3,5 z 5`) and a half-filled star is `aria-pressed="mixed"`, so a
 * screen reader hears halves too. It only reports the choice; the caller saves and handles errors.
 */
export function RatingInput({
  value,
  onChange,
  label = 'Hodnocení',
  disabled,
  busy,
  id,
  'data-testid': testId,
}: RatingInputProps) {
  const descId = useId();
  const blocked = Boolean(disabled || busy);
  const current = value === null ? null : roundRating(value);
  return (
    <div
      className="hb-rating-input"
      role="group"
      aria-label={label}
      aria-describedby={descId}
      aria-busy={busy || undefined}
      id={id}
      data-testid={testId}
    >
      <span id={descId} className="hb-sr-only">
        {current === null ? 'Bez hodnocení' : `${formatRating(current)} z 5`}
      </span>
      {[1, 2, 3, 4, 5].map((n) => {
        const kind = current === null ? 'empty' : starKind(current, n);
        return (
          <button
            key={n}
            type="button"
            className="hb-rating-btn"
            aria-label={`${n} z 5`}
            aria-pressed={kind === 'full' ? true : kind === 'half' ? 'mixed' : false}
            disabled={blocked}
            onClick={() => onChange(current === n ? n - 0.5 : n)}
            data-testid={testId && `${testId}-${n}`}
          >
            <Star kind={kind} />
          </button>
        );
      })}
      {value !== null && (
        <button
          type="button"
          className="hb-rating-clear"
          disabled={blocked}
          onClick={() => onChange(null)}
          data-testid={testId && `${testId}-clear`}
        >
          Smazat
        </button>
      )}
    </div>
  );
}
