/**
 * Period-over-period analysis for the Trends page.
 *
 * Each row here answers a specific operational question. Nothing is included
 * because it was easy to compute.
 */

import { CaseType, DerivedCase } from '@/types/case';
import { addDays, daysBetween, startOfDay } from '@/utils/date';
import { percentChange, roundCents } from '@/utils/money';
import type { DateRange } from './filters';
import {
  reportedInRange,
  resolutionDurations,
  resolvedInRange,
  sumAtRisk,
  sumRecovered,
  unresolved,
} from './kpis';

export interface PeriodStats {
  label: string;
  range: DateRange;
  newCases: number;
  newAtRisk: number;
  resolvedCases: number;
  recovered: number;
  /** newAtRisk - exposure cleared. Positive means the backlog grew. */
  netChange: number;
  averageResolutionDays: number | null;
  averageAmountPerCase: number | null;
  missedParkingCases: number;
  hotTicketCases: number;
}

function averageOf(values: number[]): number | null {
  if (!values.length) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

export function computePeriodStats(
  cases: DerivedCase[],
  range: DateRange,
  label: string,
): PeriodStats {
  const reported = reportedInRange(cases, range);
  const resolved = resolvedInRange(cases, range);
  const newAtRisk = sumAtRisk(reported);

  return {
    label,
    range,
    newCases: reported.length,
    newAtRisk,
    resolvedCases: resolved.length,
    recovered: sumRecovered(resolved),
    netChange: roundCents(newAtRisk - sumAtRisk(resolved)),
    averageResolutionDays: averageOf(resolutionDurations(resolved)),
    averageAmountPerCase: reported.length ? roundCents(newAtRisk / reported.length) : null,
    missedParkingCases: reported.filter((c) => c.caseType === CaseType.MISSED_PARKING).length,
    hotTicketCases: reported.filter((c) => c.caseType === CaseType.HOT_TICKET).length,
  };
}

export interface ComparisonRow {
  metric: string;
  current: number | null;
  previous: number | null;
  delta: number | null;
  percentDelta: number | null;
  format: 'currency' | 'number' | 'days' | 'percent';
  /** Whether an increase is good news, for the delta's colour. */
  higherIsBetter: boolean;
}

/**
 * Build the side-by-side comparison table.
 *
 * Deltas are computed here rather than in the table component so the "is this
 * good?" judgment stays with the metric definition.
 */
export function buildComparison(
  current: PeriodStats,
  previous: PeriodStats,
): ComparisonRow[] {
  const rows: Array<Omit<ComparisonRow, 'delta' | 'percentDelta'>> = [
    {
      metric: 'Newly missed revenue',
      current: current.newAtRisk,
      previous: previous.newAtRisk,
      format: 'currency',
      higherIsBetter: false,
    },
    {
      metric: 'New cases',
      current: current.newCases,
      previous: previous.newCases,
      format: 'number',
      higherIsBetter: false,
    },
    {
      metric: 'Revenue recovered',
      current: current.recovered,
      previous: previous.recovered,
      format: 'currency',
      higherIsBetter: true,
    },
    {
      metric: 'Cases resolved',
      current: current.resolvedCases,
      previous: previous.resolvedCases,
      format: 'number',
      higherIsBetter: true,
    },
    {
      metric: 'Net change in balance',
      current: current.netChange,
      previous: previous.netChange,
      format: 'currency',
      higherIsBetter: false,
    },
    {
      metric: 'Avg. resolution time',
      current: current.averageResolutionDays,
      previous: previous.averageResolutionDays,
      format: 'days',
      higherIsBetter: false,
    },
    {
      metric: 'Avg. amount per case',
      current: current.averageAmountPerCase,
      previous: previous.averageAmountPerCase,
      format: 'currency',
      higherIsBetter: false,
    },
    {
      metric: 'Missed parking cases',
      current: current.missedParkingCases,
      previous: previous.missedParkingCases,
      format: 'number',
      higherIsBetter: false,
    },
    {
      metric: 'Hot ticket cases',
      current: current.hotTicketCases,
      previous: previous.hotTicketCases,
      format: 'number',
      higherIsBetter: false,
    },
  ];

  return rows.map((row) => ({
    ...row,
    delta:
      row.current != null && row.previous != null
        ? roundCents(row.current - row.previous)
        : null,
    percentDelta:
      row.current != null && row.previous != null
        ? percentChange(row.current, row.previous)
        : null,
  }));
}

export interface AgeDistributionBin {
  label: string;
  /** Lower bound in days, inclusive. */
  from: number;
  cases: number;
  amount: number;
}

/**
 * Histogram of open-case age.
 *
 * Finer-grained than the five aging buckets on the Overview: this is for
 * spotting where in the lifecycle cases actually stall, which the coarse
 * buckets smooth over.
 */
export function ageDistribution(cases: DerivedCase[]): AgeDistributionBin[] {
  const bins = [0, 2, 4, 6, 8, 11, 15, 21, 30];
  const open = unresolved(cases);

  return bins.map((from, i) => {
    const to = bins[i + 1] ?? Infinity;
    const rows = open.filter(
      (c) => c.daysOpen != null && c.daysOpen >= from && c.daysOpen < to,
    );
    return {
      label: to === Infinity ? `${from}+` : to - from === 1 ? `${from}` : `${from}–${to - 1}`,
      from,
      cases: rows.length,
      amount: sumAtRisk(rows),
    };
  });
}

export interface ResolutionTimeTrendPoint {
  label: string;
  key: string;
  median: number | null;
  /** 25th and 75th percentile, drawn as a band behind the median line. */
  p25: number | null;
  p75: number | null;
  cases: number;
}

function percentile(sorted: number[], p: number): number | null {
  if (!sorted.length) return null;
  const index = (sorted.length - 1) * p;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (index - lower);
}

/**
 * Median resolution time per week, with an interquartile band.
 *
 * The band matters: a mean alone hides the case that took 24 days, and that
 * case is the one worth investigating.
 */
export function resolutionTimeTrend(
  cases: DerivedCase[],
  range: DateRange,
  weeks = 12,
): ResolutionTimeTrendPoint[] {
  const points: ResolutionTimeTrendPoint[] = [];
  const end = startOfDay(range.to);

  for (let i = weeks - 1; i >= 0; i--) {
    const to = addDays(end, -i * 7);
    const from = addDays(to, -6);
    const window: DateRange = { from, to, preset: range.preset };
    const resolved = resolvedInRange(cases, window);
    const durations = resolutionDurations(resolved).sort((a, b) => a - b);

    points.push({
      key: from.toISOString().slice(0, 10),
      label: `${from.getMonth() + 1}/${from.getDate()}`,
      median: percentile(durations, 0.5),
      p25: percentile(durations, 0.25),
      p75: percentile(durations, 0.75),
      cases: resolved.length,
    });
  }

  return points;
}

/**
 * Recovery rate per week — recovered dollars over at-risk dollars among cases
 * closed that week.
 */
export interface RecoveryRatePoint {
  key: string;
  label: string;
  rate: number | null;
  recovered: number;
  eligible: number;
}

export function recoveryRateTrend(
  cases: DerivedCase[],
  range: DateRange,
  weeks = 12,
): RecoveryRatePoint[] {
  const points: RecoveryRatePoint[] = [];
  const end = startOfDay(range.to);

  for (let i = weeks - 1; i >= 0; i--) {
    const to = addDays(end, -i * 7);
    const from = addDays(to, -6);
    const resolved = resolvedInRange(cases, { from, to, preset: range.preset });
    const eligible = sumAtRisk(resolved);
    const recovered = sumRecovered(resolved);

    points.push({
      key: from.toISOString().slice(0, 10),
      label: `${from.getMonth() + 1}/${from.getDate()}`,
      rate: eligible > 0 ? recovered / eligible : null,
      recovered,
      eligible,
    });
  }

  return points;
}

/** Backlog velocity: are we closing cases faster than they arrive? */
export function throughputRatio(cases: DerivedCase[], range: DateRange): number | null {
  const opened = reportedInRange(cases, range).length;
  const closed = resolvedInRange(cases, range).length;
  if (opened === 0) return null;
  return closed / opened;
}

/** Days of backlog at the current clearance rate. Null when nothing is clearing. */
export function daysOfBacklog(cases: DerivedCase[], range: DateRange): number | null {
  const closed = resolvedInRange(cases, range);
  const span = Math.max(1, daysBetween(range.from, range.to) + 1);
  const perDay = closed.length / span;
  if (perDay <= 0) return null;
  return unresolved(cases).length / perDay;
}
