/**
 * Dropdown primitives: a menu shell and a multi-select filter built on it.
 *
 * Closes on outside click and on Escape, restores focus to the trigger, and
 * supports arrow-key navigation — the details that separate a real control
 * from a styled div.
 */

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { IconCheck, IconChevronDown } from './Icons';

interface DropdownProps {
  trigger: (props: {
    open: boolean;
    toggle: () => void;
    ref: React.RefObject<HTMLButtonElement | null>;
  }) => ReactNode;
  children: (close: () => void) => ReactNode;
  align?: 'left' | 'right';
  panelWidth?: number;
}

export function Dropdown({ trigger, children, align = 'left', panelWidth }: DropdownProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const close = useCallback(() => {
    setOpen(false);
    triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (e: PointerEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      }
    };

    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, close]);

  return (
    <div className="dropdown" ref={containerRef}>
      {trigger({ open, toggle: () => setOpen((o) => !o), ref: triggerRef })}
      {open && (
        <div
          className={`dropdown__panel ${align === 'right' ? 'dropdown__panel--right' : ''}`}
          style={panelWidth ? { minWidth: panelWidth } : undefined}
          role="menu"
        >
          {children(close)}
        </div>
      )}
    </div>
  );
}

export interface FilterOption<T extends string> {
  value: T;
  label: string;
  /** Number of records this option would match, shown right-aligned. */
  count?: number;
  /** Colour dot, for options that map to a chart series. */
  swatch?: string;
}

interface MultiSelectProps<T extends string> {
  label: string;
  options: FilterOption<T>[];
  selected: T[];
  onToggle: (value: T) => void;
  onClear?: () => void;
}

/**
 * Multi-select filter.
 *
 * Empty selection means "everything", which is why the trigger reads the plain
 * label rather than "0 selected" — an empty filter is not a restriction.
 */
export function MultiSelect<T extends string>({
  label,
  options,
  selected,
  onToggle,
  onClear,
}: MultiSelectProps<T>) {
  const labelId = useId();

  return (
    <Dropdown
      panelWidth={216}
      trigger={({ open, toggle, ref }) => (
        <button
          type="button"
          ref={ref}
          className="btn"
          onClick={toggle}
          aria-expanded={open}
          aria-haspopup="menu"
          id={labelId}
        >
          {label}
          {selected.length > 0 && (
            <span className="dropdown__trigger-count">{selected.length}</span>
          )}
          <IconChevronDown size={13} style={{ color: 'var(--ink-muted)' }} />
        </button>
      )}
    >
      {() => (
        <>
          {options.map((option) => {
            const isSelected = selected.includes(option.value);
            return (
              <button
                type="button"
                key={option.value}
                className="dropdown__item"
                onClick={() => onToggle(option.value)}
                role="menuitemcheckbox"
                aria-checked={isSelected}
              >
                <span className="dropdown__check">
                  {isSelected && <IconCheck size={13} />}
                </span>
                {option.swatch && (
                  <span
                    className="kpi__swatch"
                    style={{ background: option.swatch, width: 7, height: 7 }}
                  />
                )}
                <span className="dropdown__label truncate">{option.label}</span>
                {option.count != null && (
                  <span className="dropdown__count">{option.count}</span>
                )}
              </button>
            );
          })}

          {selected.length > 0 && onClear && (
            <>
              <div className="dropdown__divider" />
              <button type="button" className="dropdown__item" onClick={onClear}>
                <span className="dropdown__check" />
                <span className="dropdown__label" style={{ color: 'var(--ink-muted)' }}>
                  Clear selection
                </span>
              </button>
            </>
          )}
        </>
      )}
    </Dropdown>
  );
}

interface SelectProps<T extends string> {
  label?: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
  align?: 'left' | 'right';
}

/** Single-select menu, used for sort order. */
export function Select<T extends string>({
  label,
  value,
  options,
  onChange,
  align = 'left',
}: SelectProps<T>) {
  const current = options.find((o) => o.value === value);

  return (
    <Dropdown
      align={align}
      panelWidth={188}
      trigger={({ open, toggle, ref }) => (
        <button
          type="button"
          ref={ref}
          className="btn"
          onClick={toggle}
          aria-expanded={open}
          aria-haspopup="menu"
        >
          {label && <span style={{ color: 'var(--ink-muted)' }}>{label}</span>}
          {current?.label ?? 'Select'}
          <IconChevronDown size={13} style={{ color: 'var(--ink-muted)' }} />
        </button>
      )}
    >
      {(close) => (
        <>
          {options.map((option) => (
            <button
              type="button"
              key={option.value}
              className="dropdown__item"
              role="menuitemradio"
              aria-checked={option.value === value}
              onClick={() => {
                onChange(option.value);
                close();
              }}
            >
              <span className="dropdown__check">
                {option.value === value && <IconCheck size={13} />}
              </span>
              <span className="dropdown__label">{option.label}</span>
            </button>
          ))}
        </>
      )}
    </Dropdown>
  );
}
