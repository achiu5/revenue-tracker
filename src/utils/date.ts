/** Date parsing and formatting. Everything is local-midnight normalized. */

const MS_PER_DAY = 86_400_000;

/**
 * Excel's day 0. Excel counts from 1900-01-01 as day 1 but also believes 1900
 * was a leap year, so the correct epoch for serials above 60 is 1899-12-30.
 */
const EXCEL_EPOCH_UTC = Date.UTC(1899, 11, 30);

/** Serials outside this window are almost certainly not dates. */
const MIN_SERIAL = 20_000; // ~1954
const MAX_SERIAL = 60_000; // ~2064

/** Strips the time component, returning local midnight of the same calendar day. */
export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function addDays(d: Date, n: number): Date {
  const next = new Date(d);
  next.setDate(next.getDate() + n);
  return next;
}

/** Local-midnight today. Centralized so tests can stub a single function. */
export function today(): Date {
  return startOfDay(new Date());
}

/**
 * Whole calendar days from `from` to `to`. Uses UTC arithmetic on the
 * midnight-normalized values so DST transitions cannot produce 0.958 days.
 */
export function daysBetween(from: Date, to: Date): number {
  const a = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const b = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((b - a) / MS_PER_DAY);
}

/**
 * Best-effort parse of a spreadsheet date cell.
 *
 * Handles: Date objects, Excel serial numbers (as number or numeric string),
 * ISO strings, and US M/D/YYYY. Returns null rather than an Invalid Date so
 * callers are forced to handle the failure.
 */
export function parseSpreadsheetDate(value: unknown): Date | null {
  if (value == null || value === '') return null;

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : startOfDay(value);
  }

  // Excel serial, either as a real number or a string of digits.
  const asNumber = typeof value === 'number' ? value : Number(String(value).trim());
  if (
    Number.isFinite(asNumber) &&
    asNumber >= MIN_SERIAL &&
    asNumber <= MAX_SERIAL &&
    // A bare "740100" folio number would fall outside the window; a 4-digit
    // year like "2025" also fails it. Both correctly return null here.
    String(value).trim() !== ''
  ) {
    const utc = EXCEL_EPOCH_UTC + Math.floor(asNumber) * MS_PER_DAY;
    const d = new Date(utc);
    return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  }

  const text = String(value).trim();
  if (!text) return null;

  // ISO YYYY-MM-DD (optionally with a time component we discard).
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (iso) {
    const d = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    return Number.isNaN(d.getTime()) ? null : d;
  }

  // US M/D/YY or M/D/YYYY, the format hotel staff actually type.
  const us = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})$/.exec(text);
  if (us) {
    const month = Number(us[1]);
    const day = Number(us[2]);
    let year = Number(us[3]);
    if (year < 100) year += year < 70 ? 2000 : 1900;
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const d = new Date(year, month - 1, day);
    // Reject overflow like 2/31 silently rolling into March.
    if (d.getMonth() !== month - 1) return null;
    return d;
  }

  const fallback = new Date(text);
  return Number.isNaN(fallback.getTime()) ? null : startOfDay(fallback);
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

const shortDate = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
});

const shortDateWithYear = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

const timeStamp = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

/** "Aug 12" — for axes and dense table cells within the current year. */
export function formatShortDate(d: Date | null): string {
  return d ? shortDate.format(d) : '—';
}

/** "Aug 12, 2026" — for detail views where the year matters. */
export function formatFullDate(d: Date | null): string {
  return d ? shortDateWithYear.format(d) : '—';
}

/** "Aug 12, 2:45 PM" — for the data freshness stamp. */
export function formatTimestamp(d: Date | null): string {
  return d ? timeStamp.format(d) : '—';
}

/** ISO YYYY-MM-DD, used as stable map keys and <input type="date"> values. */
export function toISODate(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function fromISODate(s: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/** "3 days", "1 day", "—". Singularizes correctly. */
export function formatDays(n: number | null): string {
  if (n == null) return '—';
  return `${n} ${n === 1 ? 'day' : 'days'}`;
}

/** Monday-based week start, matching how hotel ops teams report. */
export function startOfWeek(d: Date): Date {
  const s = startOfDay(d);
  const dow = (s.getDay() + 6) % 7; // Mon = 0
  return addDays(s, -dow);
}

export function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

/** "Week of Aug 10" */
export function formatWeekLabel(d: Date): string {
  return `Wk ${shortDate.format(d)}`;
}

/** "Aug 2026" */
const monthLabel = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  year: 'numeric',
});
export function formatMonthLabel(d: Date): string {
  return monthLabel.format(d);
}

/** Inclusive on both ends, at day granularity. Null dates are never in range. */
export function isWithin(d: Date | null, from: Date, to: Date): boolean {
  if (!d) return false;
  const t = startOfDay(d).getTime();
  return t >= startOfDay(from).getTime() && t <= startOfDay(to).getTime();
}
