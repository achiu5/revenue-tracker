/**
 * Search input with a debounced commit.
 *
 * Typing updates local state immediately (so the field never feels laggy) but
 * only pushes to the URL-backed filter state after a pause — otherwise every
 * keystroke would rewrite history and re-filter thousands of rows.
 */

import { useEffect, useRef, useState } from 'react';
import { IconClose, IconSearch } from './Icons';

interface SearchInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  delay?: number;
  autoFocusKey?: string;
}

export function SearchInput({
  value,
  onChange,
  placeholder = 'Search',
  delay = 220,
  autoFocusKey,
}: SearchInputProps) {
  const [local, setLocal] = useState(value);
  const inputRef = useRef<HTMLInputElement>(null);
  const isTyping = useRef(false);

  // Accept external changes (clear-all, a shared link) without clobbering
  // whatever the user is mid-way through typing.
  useEffect(() => {
    if (!isTyping.current) setLocal(value);
  }, [value]);

  useEffect(() => {
    if (local === value) return;
    const id = setTimeout(() => {
      isTyping.current = false;
      onChange(local);
    }, delay);
    return () => clearTimeout(id);
  }, [local, value, onChange, delay]);

  // "/" focuses search, the convention in every keyboard-driven tool.
  useEffect(() => {
    if (!autoFocusKey) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key !== autoFocusKey) return;
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return;
      e.preventDefault();
      inputRef.current?.focus();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [autoFocusKey]);

  return (
    <div className="search">
      <span className="search__icon">
        <IconSearch size={14} />
      </span>
      <input
        ref={inputRef}
        type="search"
        className="input"
        value={local}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(e) => {
          isTyping.current = true;
          setLocal(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && local) {
            e.preventDefault();
            setLocal('');
          }
        }}
      />
      {local && (
        <button
          type="button"
          className="search__clear"
          onClick={() => {
            setLocal('');
            inputRef.current?.focus();
          }}
          aria-label="Clear search"
        >
          <IconClose size={13} />
        </button>
      )}
    </div>
  );
}
