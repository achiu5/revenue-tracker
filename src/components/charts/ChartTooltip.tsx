/**
 * Shared tooltip shell for every chart.
 *
 * Values are pre-formatted by the caller so a tooltip never decides how money
 * should look. Text uses ink tokens, never the series colour — the swatch
 * beside the label carries identity.
 */

import type { ReactNode } from 'react';

export interface TooltipRow {
  label: string;
  value: string;
  color?: string;
  /** Dashed swatch, for reference lines rather than data series. */
  dashed?: boolean;
}

interface ChartTooltipProps {
  title: ReactNode;
  rows: TooltipRow[];
  note?: ReactNode;
}

export function ChartTooltip({ title, rows, note }: ChartTooltipProps) {
  return (
    <div className="chart-tooltip">
      <div className="chart-tooltip__title">{title}</div>
      {rows.map((row) => (
        <div className="chart-tooltip__row" key={row.label}>
          {row.color && (
            <span
              className="chart-tooltip__swatch"
              style={
                row.dashed
                  ? { border: `1.5px dashed ${row.color}`, background: 'transparent' }
                  : { background: row.color }
              }
            />
          )}
          <span className="chart-tooltip__label">{row.label}</span>
          <span className="chart-tooltip__value">{row.value}</span>
        </div>
      ))}
      {note && <div className="chart-tooltip__note">{note}</div>}
    </div>
  );
}

interface LegendItem {
  label: string;
  color: string;
  shape?: 'line' | 'square' | 'dashed';
}

/**
 * Legend.
 *
 * Present whenever there are two or more series — identity is never carried by
 * colour alone, which also covers the aqua series that sits below 3:1 contrast
 * on the light surface.
 */
export function ChartLegend({ items }: { items: LegendItem[] }) {
  if (items.length < 2) return null;

  return (
    <div className="legend">
      {items.map((item) => (
        <span className="legend__item" key={item.label}>
          <span
            className={`legend__mark ${
              item.shape === 'square'
                ? 'legend__mark--square'
                : item.shape === 'dashed'
                  ? 'legend__mark--dashed'
                  : ''
            }`}
            style={
              item.shape === 'dashed'
                ? { color: item.color }
                : { background: item.color }
            }
          />
          {item.label}
        </span>
      ))}
    </div>
  );
}
