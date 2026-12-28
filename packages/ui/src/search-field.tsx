import { useRef, type InputHTMLAttributes } from 'react';
import { Icon } from './icons.js';

/**
 * Search input with a magnifier and a clear button (issue #291, first used by Nákupy).
 *
 * Where it ends: a controlled field only; debouncing, the query and the result count belong
 * to the module. The visible placeholder never replaces the accessible name (`label`). The
 * field and the clear button are at least 44 px high.
 */
export function SearchField({
  value,
  onChange,
  label,
  placeholder,
  clearLabel = 'Vymazat hledání',
  className = '',
  ...props
}: {
  value: string;
  onChange: (value: string) => void;
  /** Accessible name of the input (e.g. „Hledat v akcích“). */
  label: string;
  placeholder?: string;
  clearLabel?: string;
  className?: string;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'className'>) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className={`hb-search ${className}`}>
      <span className="hb-search-icon" aria-hidden="true">
        <Icon name="search" size={20} />
      </span>
      <input
        {...props}
        ref={input}
        type="search"
        className="hb-search-input"
        value={value}
        aria-label={label}
        placeholder={placeholder}
        autoComplete="off"
        enterKeyHint="search"
        onChange={(event) => onChange(event.target.value)}
      />
      {value && (
        <button
          type="button"
          className="hb-search-clear"
          aria-label={clearLabel}
          onClick={() => {
            onChange('');
            input.current?.focus();
          }}
        >
          <Icon name="close" size={18} />
        </button>
      )}
    </div>
  );
}
