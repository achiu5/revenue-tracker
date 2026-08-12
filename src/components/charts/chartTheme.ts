/**
 * Shared chart configuration.
 *
 * Recharts takes concrete colour strings rather than CSS variables in some
 * props, so the token values are read off the document at runtime and cached.
 * This keeps light/dark switching working without duplicating hexes in TS.
 */

import { AGING_BUCKET_ORDER } from '@/types/case';

/** Reads a CSS custom property from :root. */
export function token(name: string, fallback = '#888'): string {
  if (typeof window === 'undefined') return fallback;
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return value || fallback;
}

/** Series identity. Colour follows the entity, never its rank in the data. */
export const SERIES = {
  missedParking: 'var(--series-missed)',
  hotTicket: 'var(--series-hot)',
  recovered: 'var(--series-recovered)',
  outstanding: 'var(--ink-primary)',
} as const;

/** Sequential ramp for aging severity — one hue, light to dark. */
export const AGING_RAMP = [
  'var(--ramp-1)',
  'var(--ramp-2)',
  'var(--ramp-3)',
  'var(--ramp-4)',
  'var(--ramp-5)',
] as const;

export function agingColor(index: number): string {
  return AGING_RAMP[Math.min(index, AGING_RAMP.length - 1)];
}

export { AGING_BUCKET_ORDER };

/** Axis and grid props shared by every cartesian chart. */
export const axisProps = {
  tickLine: false,
  axisLine: false,
  tick: { fontSize: 11, fill: 'var(--ink-muted)' },
} as const;

export const gridProps = {
  strokeDasharray: '0',
  vertical: false,
  stroke: 'var(--grid)',
} as const;

/**
 * Entry animations are off everywhere.
 *
 * Two reasons. Analytically, a manager re-filtering a dashboard wants the new
 * numbers immediately, not a half-second of bars growing. Practically,
 * Recharts drives its reveal with a requestAnimationFrame-backed clip path,
 * and rAF does not fire in a backgrounded tab — so a chart mounted while the
 * tab is hidden stays clipped to zero width and never paints at all.
 */
export const NO_ANIM = { isAnimationActive: false } as const;

/** Thin marks: 2px lines, 4px rounded data-ends, ≥8px markers. */
export const LINE_WIDTH = 2;
export const BAR_RADIUS: [number, number, number, number] = [3, 3, 0, 0];
export const BAR_RADIUS_H: [number, number, number, number] = [0, 3, 3, 0];
export const DOT_SIZE = 8;

/** 2px surface gap between adjacent/stacked fills, per the mark spec. */
export const STACK_GAP = { stroke: 'var(--surface)', strokeWidth: 2 };

export const CHART_MARGIN = { top: 8, right: 8, bottom: 0, left: 0 };
