/**
 * Time-series construction for the trend charts.
 *
 * The central series is the running total of **missed revenue**: parking
 * revenue that was never collected, as of the end of each day.
 *
 * The distinction that matters here is between *closing a case* and *getting
 * the money*. A hot ticket written off because the car is gone is a closed
 * case, but nothing was ever collected — the revenue is still missed, and it
 * stays missed forever. Only two things take a dollar back out of this line:
 * it was actually charged to a folio, or it turned out never to be owed
 * (a park package, or a duplicate record of an incident already counted).
 *
 * Treating a write-off as if it cleared the balance is what the earlier
 * version of this chart did, and it drew a line that fell to zero across
 * months where in fact nothing was recovered at all.
 */

import { CaseType, DerivedCase, ResolutionStatus } from '@/types/case';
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
  /** Dollars newly reported missing in this bucket. */
  newAtRisk: number;
  /** Dollars actually collected in this bucket. Reduces missed revenue. */
  recovered: number;
  /**
   * Dollars found never to have been owed — park packages and duplicate
   * records. Also reduces missed revenue, but no money changed hands.
   */
  notOwed: number;
  /**
   * Dollars closed without ever collecting. Realized loss, so this does NOT
   * reduce missed revenue; it is the part of the line that will never come
   * back down.
   */
  writtenOff: number;
  /** Cumulative revenue never collected, as of the END of this bucket. */
  missedRevenue: number;
  /** The still-workable slice of `missedRevenue` at the end of this bucket. */
  stillCollectible: number;
  newCases: number;
  resolvedCases: number;
}

/**
 * Resolutions that take a dollar back out of missed revenue.
 *
 * RESOLVED_CHARGED is money in. RESOLVED_NO_CHARGE and DUPLICATE were never
 * real revenue — a bundled park package, or the same car counted twice — so
 * leaving them in would overstate the loss. WRITTEN_OFF is deliberately
 * absent: the case is closed but the money never arrived.
 */
const RECOVERS_OR_VOIDS: readonly ResolutionStatus[] = [
  ResolutionStatus.RESOLVED_CHARGED,
  ResolutionStatus.RESOLVED_NO_CHARGE,
  ResolutionStatus.DUPLICATE,
];

/** True when resolving this case removes its amount from missed revenue. */
function reducesMissedRevenue(c: DerivedCase): boolean {
  return RECOVERS_OR_VOIDS.includes(c.resolutionStatus);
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
 * The running total is computed from the FULL case set rather than the windowed
 * one, because revenue missed before the window is still missed inside it.
 * Filtering by date would restart the line at zero on day one of every window.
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

  const newByBucket = new Map<string, { amount: number; count: number }>();
  const recoveredByBucket = new Map<string, { amount: number; count: number }>();
  const notOwedByBucket = new Map<string, number>();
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

      if (reducesMissedRevenue(c)) {
        // Charged cases are already counted through amountRecovered; what is
        // left here is the amount that turned out never to be owed.
        const voided = roundCents(c.amountAtRisk - c.amountRecovered);
        if (voided > 0) {
          notOwedByBucket.set(key, (notOwedByBucket.get(key) ?? 0) + voided);
        }
      } else {
        writtenOffByBucket.set(key, (writtenOffByBucket.get(key) ?? 0) + c.amountAtRisk);
      }
    }
  }

  // Opening position: everything reported before the window, less whatever was
  // recovered or voided before the window. Write-offs are deliberately not
  // subtracted — that revenue stays missed.
  const windowStart = bucketStart(range.from, granularity);
  let missed = 0;
  let collectible = 0;
  for (const c of cases) {
    if (!c.dateReported) continue;
    if (c.dateReported.getTime() >= windowStart.getTime()) continue;

    const resolvedBefore =
      !c.isUnresolved &&
      c.resolutionDate != null &&
      c.resolutionDate.getTime() < windowStart.getTime();

    if (!resolvedBefore) {
      missed += c.amountAtRisk;
      collectible += c.amountAtRisk;
    } else if (!reducesMissedRevenue(c)) {
      // Closed without collecting: permanently missed, no longer workable.
      missed += c.amountAtRisk;
    }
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
    const resolved = recoveredByBucket.get(key) ?? { amount: 0, count: 0 };
    const notOwed = notOwedByBucket.get(key) ?? 0;
    const writtenOff = writtenOffByBucket.get(key) ?? 0;

    // Missed revenue only falls when money actually arrives, or when an amount
    // proves never to have been owed. A write-off closes the case but leaves
    // the dollars in the line.
    missed = missed + added.amount - resolved.amount - notOwed;

    // Still-collectible drops for every resolution, including write-offs:
    // once the car is gone there is nothing left to work.
    collectible = collectible + added.amount - resolved.amount - notOwed - writtenOff;

    points.push({
      key,
      label: bucketLabel(cursor, granularity),
      date: new Date(cursor),
      newAtRisk: roundCents(added.amount),
      recovered: roundCents(resolved.amount),
      notOwed: roundCents(notOwed),
      writtenOff: roundCents(writtenOff),
      missedRevenue: roundCents(Math.max(0, missed)),
      stillCollectible: roundCents(Math.max(0, collectible)),
      newCases: added.count,
      resolvedCases: resolved.count,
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
    return p.missedRevenue;
  });
}
