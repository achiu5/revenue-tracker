/**
 * Time-series construction for the trend charts.
 *
 * The central series is the running *net outstanding balance*: the dollars
 * still unresolved at the end of each day. That is the only series that
 * answers "is this getting better or worse", which is the question the chart
 * exists to answer. New-at-risk and recovered are shown as the two forces that
 * move it.
 */

import { CaseType, DerivedCase } from '@/types/case';
import {
  addDays,
  daysBetween,
  formatMonthLabel,
  formatShortDate,
  formatWeekLabel,
  startOfDay,
  startOfMonth,
  startOfWeek,
  toISODate,
} from '@/utils/date';
import { roundCents } from '@/utils/money';
import type { DateRange } from './filters';

export interface TimePoint {
  /** ISO date of the bucket start — stable key, never displayed. */
  key: string;
  /** Axis label, already formatted for the chosen granularity. */
  label: string;
  date: Date;
  /** Dollars newly reported at risk in this bucket. */
  newAtRisk: number;
  /** Dollars actually collected in this bucket. */
  recovered: number;
  /** Dollars closed without collecting — realized loss. */
  writtenOff: number;
  /** Unresolved dollars outstanding at the END of this bucket. */
  netOutstanding: number;
  newCases: number;
  resolvedCases: number;
}

export type Granularity = 'day' | 'week' | 'month';

/** Pick a granularity that keeps the axis readable at any range length. */
export function autoGranularity(range: DateRange): Granularity {
  const span = daysBetween(range.from, range.to);
  if (span <= 45) return 'day';
  if (span <= 200) return 'week';
  return 'month';
}

function bucketStart(d: Date, g: Granularity): Date {
  if (g === 'week') return startOfWeek(d);
  if (g === 'month') return startOfMonth(d);
  return startOfDay(d);
}

function bucketLabel(d: Date, g: Granularity): string {
  if (g === 'week') return formatWeekLabel(d);
  if (g === 'month') return formatMonthLabel(d);
  return formatShortDate(d);
}

function nextBucket(d: Date, g: Granularity): Date {
  if (g === 'week') return addDays(d, 7);
  if (g === 'month') return new Date(d.getFullYear(), d.getMonth() + 1, 1);
  return addDays(d, 1);
}

/**
 * Build the series.
 *
 * The outstanding balance is computed from the FULL case set rather than the
 * windowed one, because a case reported before the window still contributes to
 * the balance inside it. Filtering by date would draw a balance line that
 * starts at zero on day one of every window, which is simply wrong.
 *
 * @param scoped cases matching the non-date filters (type, status, search)
 * @param range  the visible window
 */
export function buildTimeSeries(
  scoped: DerivedCase[],
  range: DateRange,
  granularity: Granularity = autoGranularity(range),
  caseType?: CaseType,
): TimePoint[] {
  const cases = caseType ? scoped.filter((c) => c.caseType === caseType) : scoped;

  // Bucket the flows.
  const newByBucket = new Map<string, { amount: number; count: number }>();
  const recoveredByBucket = new Map<string, { amount: number; count: number }>();
  const writtenOffByBucket = new Map<string, number>();

  for (const c of cases) {
    if (c.dateReported) {
      const key = toISODate(bucketStart(c.dateReported, granularity));
      const entry = newByBucket.get(key) ?? { amount: 0, count: 0 };
      entry.amount += c.amountAtRisk;
      entry.count += 1;
      newByBucket.set(key, entry);
    }
    if (!c.isUnresolved && c.resolutionDate) {
      const key = toISODate(bucketStart(c.resolutionDate, granularity));
      const entry = recoveredByBucket.get(key) ?? { amount: 0, count: 0 };
      entry.amount += c.amountRecovered;
      entry.count += 1;
      recoveredByBucket.set(key, entry);

      if (c.amountRecovered === 0) {
        writtenOffByBucket.set(key, (writtenOffByBucket.get(key) ?? 0) + c.amountAtRisk);
      }
    }
  }

  // Opening balance: everything reported before the window that had not been
  // resolved by the time the window opened.
  const windowStart = bucketStart(range.from, granularity);
  let balance = 0;
  for (const c of cases) {
    if (!c.dateReported) continue;
    if (c.dateReported.getTime() >= windowStart.getTime()) continue;
    const clearedBefore =
      !c.isUnresolved &&
      c.resolutionDate != null &&
      c.resolutionDate.getTime() < windowStart.getTime();
    if (!clearedBefore) balance += c.amountAtRisk;
  }

  const points: TimePoint[] = [];
  const end = bucketStart(range.to, granularity);

  for (
    let cursor = windowStart;
    cursor.getTime() <= end.getTime();
    cursor = nextBucket(cursor, granularity)
  ) {
    const key = toISODate(cursor);
    const added = newByBucket.get(key) ?? { amount: 0, count: 0 };
    const cleared = recoveredByBucket.get(key) ?? { amount: 0, count: 0 };
    const writtenOff = writtenOffByBucket.get(key) ?? 0;

    // A resolved case leaves the balance at its full at-risk value regardless
    // of how much was collected — the exposure is gone either way.
    const clearedExposure = cleared.amount + writtenOff;
    balance = balance + added.amount - clearedExposure;

    points.push({
      key,
      label: bucketLabel(cursor, granularity),
      date: new Date(cursor),
      newAtRisk: roundCents(added.amount),
      recovered: roundCents(cleared.amount),
      writtenOff: roundCents(writtenOff),
      netOutstanding: roundCents(Math.max(0, balance)),
      newCases: added.count,
      resolvedCases: cleared.count,
    });
  }

  return points;
}

/**
 * A compact series for KPI sparklines: one value per day over the window.
 * Returns bare numbers because a sparkline has no axes to label.
 */
export function buildSparkline(
  cases: DerivedCase[],
  range: DateRange,
  metric: 'atRisk' | 'recovered' | 'count',
): number[] {
  const points = buildTimeSeries(cases, range, autoGranularity(range));
  return points.map((p) => {
    if (metric === 'recovered') return p.recovered;
    if (metric === 'count') return p.newCases;
    return p.netOutstanding;
  });
}
