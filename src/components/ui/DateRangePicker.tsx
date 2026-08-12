/**
 * Date range control: preset rows plus a custom range behind a divider.
 */

import { useState } from 'react';
import {
  RANGE_PRESET_LABELS,
  RangePreset,
  resolvePreset,
  type DateRange,
} from '@/selectors/filters';
import { formatShortDate, fromISODate, toISODate } from '@/utils/date';
import { Dropdown } from './Dropdown';
import { IconCalendar, IconCheck, IconChevronDown } from './Icons';

const PRESETS: RangePreset[] = [
  RangePreset.THIS_WEEK,
  RangePreset.THIS_MONTH,
  RangePreset.LAST_30,
  RangePreset.LAST_90,
  RangePreset.ALL_TIME,
];

interface DateRangePickerProps {
  range: DateRange;
  onChange: (range: DateRange) => void;
}

export function DateRangePicker({ range, onChange }: DateRangePickerProps) {
  const [customFrom, setCustomFrom] = useState(toISODate(range.from));
  const [customTo, setCustomTo] = useState(toISODate(range.to));

  const triggerLabel =
    range.preset === RangePreset.CUSTOM
      ? `${formatShortDate(range.from)} – ${formatShortDate(range.to)}`
      : RANGE_PRESET_LABELS[range.preset];

  const applyCustom = (close: () => void) => {
    const from = fromISODate(customFrom);
    const to = fromISODate(customTo);
    if (!from || !to) return;
    // Tolerate a reversed range rather than rejecting it.
    const [start, end] = from.getTime() <= to.getTime() ? [from, to] : [to, from];
    onChange({ from: start, to: end, preset: RangePreset.CUSTOM });
    close();
  };

  return (
    <Dropdown
      align="right"
      panelWidth={224}
      trigger={({ open, toggle, ref }) => (
        <button
          type="button"
          ref={ref}
          className="btn"
          onClick={toggle}
          aria-expanded={open}
          aria-haspopup="menu"
          aria-label={`Date range: ${triggerLabel}`}
        >
          <IconCalendar size={14} style={{ color: 'var(--ink-muted)' }} />
          {triggerLabel}
          <IconChevronDown size={13} style={{ color: 'var(--ink-muted)' }} />
        </button>
      )}
    >
      {(close) => (
        <>
          {PRESETS.map((preset) => (
            <button
              type="button"
              key={preset}
              className="dropdown__item"
              role="menuitemradio"
              aria-checked={range.preset === preset}
              onClick={() => {
                onChange(resolvePreset(preset));
                close();
              }}
            >
              <span className="dropdown__check">
                {range.preset === preset && <IconCheck size={13} />}
              </span>
              <span className="dropdown__label">{RANGE_PRESET_LABELS[preset]}</span>
            </button>
          ))}

          <div className="dropdown__divider" />

          <div className="dropdown__section">
            <p className="eyebrow" style={{ marginBottom: 'var(--sp-2)' }}>
              Custom range
            </p>
            <div style={{ display: 'grid', gap: 'var(--sp-2)' }}>
              <label style={{ display: 'grid', gap: 3 }}>
                <span style={{ fontSize: 'var(--text-2xs)', color: 'var(--ink-muted)' }}>
                  From
                </span>
                <input
                  type="date"
                  className="input"
                  value={customFrom}
                  max={customTo}
                  onChange={(e) => setCustomFrom(e.target.value)}
                />
              </label>
              <label style={{ display: 'grid', gap: 3 }}>
                <span style={{ fontSize: 'var(--text-2xs)', color: 'var(--ink-muted)' }}>
                  To
                </span>
                <input
                  type="date"
                  className="input"
                  value={customTo}
                  min={customFrom}
                  onChange={(e) => setCustomTo(e.target.value)}
                />
              </label>
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => applyCustom(close)}
              >
                Apply range
              </button>
            </div>
          </div>
        </>
      )}
    </Dropdown>
  );
}
