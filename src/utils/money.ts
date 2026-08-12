/** Currency parsing and formatting. */

const usd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const usdWhole = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

const compact = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  notation: 'compact',
  maximumFractionDigits: 1,
});

/** "$64.90" — tables, tooltips, anything the finance team reconciles. */
export function formatCurrency(n: number): string {
  return usd.format(n);
}

/** "$1,247" — KPI headlines, where cents are noise. */
export function formatCurrencyWhole(n: number): string {
  return usdWhole.format(n);
}

/** "$1.2K" — axis ticks only, where horizontal space is scarce. */
export function formatCurrencyCompact(n: number): string {
  if (Math.abs(n) < 1000) return usdWhole.format(n);
  return compact.format(n);
}

/** "+$240" / "-$240" — always signed, for period-over-period deltas. */
export function formatCurrencyDelta(n: number): string {
  const sign = n > 0 ? '+' : n < 0 ? '-' : '';
  return `${sign}${usdWhole.format(Math.abs(n))}`;
}

/** "12.4%". Returns "—" for a null rate so empty denominators read honestly. */
export function formatPercent(n: number | null, digits = 1): string {
  if (n == null || !Number.isFinite(n)) return '—';
  return `${(n * 100).toFixed(digits)}%`;
}

/** "+12.4%" / "-12.4%" */
export function formatPercentDelta(n: number | null, digits = 1): string {
  if (n == null || !Number.isFinite(n)) return '—';
  const sign = n > 0 ? '+' : '';
  return `${sign}${(n * 100).toFixed(digits)}%`;
}

/**
 * Parse a spreadsheet money cell. Tolerates "$59.00", "59", " 59 ", "1,234.50"
 * and parenthesized negatives. Returns null when there is nothing numeric,
 * which the caller turns into a MISSING_RATE flag rather than a silent 0.
 */
export function parseMoney(value: unknown): number | null {
  if (value == null || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;

  let text = String(value).trim();
  if (!text) return null;

  let negative = false;
  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1);
  }

  text = text.replace(/[$,\s]/g, '');
  if (text.startsWith('-')) {
    negative = true;
    text = text.slice(1);
  }

  const n = Number(text);
  if (!Number.isFinite(n)) return null;
  return negative ? -n : n;
}

/**
 * Percentage change from `previous` to `current`.
 *
 * Returns null when the previous period was zero — "infinite % increase" is
 * not a number a manager can act on, so the UI renders "—" and shows the
 * absolute delta instead.
 */
export function percentChange(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return (current - previous) / Math.abs(previous);
}

/** Round to cents. Guards against 0.1 + 0.2 drift accumulating over sums. */
export function roundCents(n: number): number {
  return Math.round(n * 100) / 100;
}
