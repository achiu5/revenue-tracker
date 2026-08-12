/**
 * KPI calculations.
 *
 * Every headline number in the product is produced here. Components receive
 * finished values; they never sum, never divide, never decide what counts as
 * resolved. That is what keeps the Overview card and the Active Cases table
 * footer from ever disagreeing.
 *
 * Cohorting convention:
 *  - "at risk" metrics cohort on dateReported (leakage that occurred in window)
 *  - "recovered" metrics cohort on resolutionDate (money collected in window)
 * Mixing the two is the classic way these dashboards start lying.
 */

import {
  CaseType,
  DerivedCase,
  ResolutionStatus,
  GuestStatus,
} from '@/types/case';
import { daysBetween, isWithin, today } from '@/utils/date';
import { percentChange, roundCents } from '@/utils/money';
import type { DateRange } from './filters';
import { previousPeriod } from './filters';

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

export function sumAtRisk(cases: DerivedCase[]): number {
  return roundCents(cases.reduce((total, c) => total + c.amountAtRisk, 0));
}

export function sumRecovered(cases: DerivedCase[]): number {
  return roundCents(cases.reduce((total, c) => total + c.amountRecovered, 0));
}

export const unresolved = (cases: DerivedCase[]): DerivedCase[] =>
  cases.filter((c) => c.isUnresolved);

export const ofType = (cases: DerivedCase[], type: CaseType): DerivedCase[] =>
  cases.filter((c) => c.caseType === type);

/** Cases whose resolution landed inside the window. */
export function resolvedInRange(cases: DerivedCase[], range: DateRange): DerivedCase[] {
  return cases.filter(
    (c) => !c.isUnresolved && c.resolutionDate && isWithin(c.resolutionDate, range.from, range.to),
  );
}

/** Cases reported inside the window, regardless of current state. */
export function reportedInRange(cases: DerivedCase[], range: DateRange): DerivedCase[] {
  return cases.filter((c) => c.dateReported && isWithin(c.dateReported, range.from, range.to));
}

function mean(values: number[]): number | null {
  if (!values.length) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// ---------------------------------------------------------------------------
// The KPI bundle
// ---------------------------------------------------------------------------

export interface Delta {
  /** Current-period value minus previous-period value. */
  absolute: number;
  /** Null when the previous period was zero, or when no prior period exists. */
  percent: number | null;
  /**
   * Whether the movement is good news. Encoded here rather than in the card,
   * because "up" is bad for revenue at risk and good for revenue recovered.
   */
  direction: 'good' | 'bad' | 'flat';
}

export interface OverviewKpis {
  /** SUM(amountAtRisk) over unresolved cases in the cohort. The headline. */
  currentPotentialLoss: number;
  currentPotentialLossDelta: Delta | null;

  missedParkingAtRisk: number;
  missedParkingCases: number;
  missedParkingDelta: Delta | null;

  hotTicketAtRisk: number;
  hotTicketCases: number;
  hotTicketDelta: Delta | null;

  openCases: number;
  openCasesDelta: Delta | null;

  revenueRecovered: number;
  recoveredCases: number;
  revenueRecoveredDelta: Delta | null;

  /** newAtRisk - resolvedAtRisk over the window. Negative means the backlog shrank. */
  netChange: number;
  newAtRisk: number;
  newCases: number;
  clearedAtRisk: number;

  /** Mean days a currently-open case has been sitting. */
  averageCaseAge: number | null;
  medianCaseAge: number | null;
  /** Age of the single oldest open case. */
  oldestCaseAge: number | null;

  averageAmountPerCase: number | null;

  /** Open cases whose guest has already departed — hardest to collect. */
  checkedOutOpenCases: number;
  checkedOutOpenValue: number;

  /** Open cases with no folio or reservation match at all. */
  unmatchedCases: number;
  unmatchedValue: number;

  flaggedCases: number;
}

export interface RecoveryKpis {
  revenueRecovered: number;
  casesResolved: number;
  /**
   * Recovered dollars / at-risk dollars among cases RESOLVED in the window.
   * Denominator excludes still-open cases deliberately: a rate you can improve
   * by leaving cases open is not a rate worth reporting.
   */
  recoveryRate: number | null;
  averageResolutionDays: number | null;
  medianResolutionDays: number | null;
  /** Dollars written off or closed uncollected — realized, permanent loss. */
  lostRevenue: number;
  lostCases: number;
  revenueRecoveredDelta: Delta | null;
  casesResolvedDelta: Delta | null;
  recoveryRateDelta: Delta | null;
  resolutionTimeDelta: Delta | null;
}

/**
 * Build a delta.
 *
 * `higherIsBetter` flips the semantic colour: revenue recovered going up is
 * good, revenue at risk going up is bad, and neither should be hardcoded in
 * the presentation layer.
 */
export function makeDelta(
  current: number,
  previous: number,
  higherIsBetter: boolean,
): Delta {
  const absolute = roundCents(current - previous);
  // Treat sub-cent movement as flat so rounding noise never renders as a trend.
  const direction: Delta['direction'] =
    Math.abs(absolute) < 0.01 ? 'flat' : (absolute > 0) === higherIsBetter ? 'good' : 'bad';
  return { absolute, percent: percentChange(current, previous), direction };
}

/**
 * Compute the Overview KPI bundle.
 *
 * Two input sets, deliberately:
 *
 * @param scoped    cases narrowed by ALL active filters, including the date
 *                  range. Cohorted on dateReported — this is "leakage that
 *                  occurred in the window" and drives the at-risk figures.
 * @param undated   the same non-date filters WITHOUT the range restriction.
 *                  Recovered revenue and the prior-period comparison read from
 *                  this set, because a case reported in June and collected in
 *                  August is August's recovery. Cohorting recoveries on report
 *                  date would silently understate them — and would make this
 *                  page disagree with the Completed page.
 * @param range     the active window
 */
export function computeOverviewKpis(
  scoped: DerivedCase[],
  undated: DerivedCase[],
  range: DateRange,
  asOf: Date = today(),
): OverviewKpis {
  const open = unresolved(scoped);
  const openMissed = ofType(open, CaseType.MISSED_PARKING);
  const openHot = ofType(open, CaseType.HOT_TICKET);

  const currentPotentialLoss = sumAtRisk(open);
  const missedParkingAtRisk = sumAtRisk(openMissed);
  const hotTicketAtRisk = sumAtRisk(openHot);

  // Recoveries cohort on resolution date against the undated set, so a case
  // reported before the window but collected inside it still counts.
  const recoveredCasesList = resolvedInRange(undated, range).filter(
    (c) => c.amountRecovered > 0,
  );
  const revenueRecovered = sumRecovered(recoveredCasesList);

  const newInWindow = reportedInRange(scoped, range);
  const newAtRisk = sumAtRisk(newInWindow);
  const clearedAtRisk = sumAtRisk(resolvedInRange(undated, range));

  // Previous-period comparison, drawn from the undated set so it honours the
  // same non-date filters the current period does.
  const prior = previousPeriod(range);
  let deltas: Pick<
    OverviewKpis,
    | 'currentPotentialLossDelta'
    | 'missedParkingDelta'
    | 'hotTicketDelta'
    | 'openCasesDelta'
    | 'revenueRecoveredDelta'
  > = {
    currentPotentialLossDelta: null,
    missedParkingDelta: null,
    hotTicketDelta: null,
    openCasesDelta: null,
    revenueRecoveredDelta: null,
  };

  if (prior) {
    const priorScoped = undated.filter(
      (c) => c.dateReported && isWithin(c.dateReported, prior.from, prior.to),
    );
    const priorOpen = unresolved(priorScoped);

    deltas = {
      currentPotentialLossDelta: makeDelta(
        currentPotentialLoss,
        sumAtRisk(priorOpen),
        false,
      ),
      missedParkingDelta: makeDelta(
        missedParkingAtRisk,
        sumAtRisk(ofType(priorOpen, CaseType.MISSED_PARKING)),
        false,
      ),
      hotTicketDelta: makeDelta(
        hotTicketAtRisk,
        sumAtRisk(ofType(priorOpen, CaseType.HOT_TICKET)),
        false,
      ),
      openCasesDelta: makeDelta(open.length, priorOpen.length, false),
      revenueRecoveredDelta: makeDelta(
        revenueRecovered,
        sumRecovered(resolvedInRange(undated, prior)),
        true,
      ),
    };
  }

  const ages = open
    .map((c) => (c.dateReported ? daysBetween(c.dateReported, asOf) : null))
    .filter((n): n is number => n != null);

  const checkedOutOpen = open.filter((c) => c.guestStatus === GuestStatus.CHECKED_OUT);
  const unmatched = open.filter((c) => !c.folio);

  return {
    currentPotentialLoss,
    missedParkingAtRisk,
    missedParkingCases: openMissed.length,
    hotTicketAtRisk,
    hotTicketCases: openHot.length,
    openCases: open.length,
    revenueRecovered,
    recoveredCases: recoveredCasesList.length,
    netChange: roundCents(newAtRisk - clearedAtRisk),
    newAtRisk,
    newCases: newInWindow.length,
    clearedAtRisk,
    averageCaseAge: mean(ages),
    medianCaseAge: median(ages),
    oldestCaseAge: ages.length ? Math.max(...ages) : null,
    averageAmountPerCase: open.length ? currentPotentialLoss / open.length : null,
    checkedOutOpenCases: checkedOutOpen.length,
    checkedOutOpenValue: sumAtRisk(checkedOutOpen),
    unmatchedCases: unmatched.length,
    unmatchedValue: sumAtRisk(unmatched),
    flaggedCases: scoped.filter((c) => c.hasQualityIssue).length,
    ...deltas,
  };
}

/** Days from report to resolution, for cases where both dates are known. */
export function resolutionDurations(cases: DerivedCase[]): number[] {
  return cases
    .filter((c) => c.dateReported && c.resolutionDate)
    .map((c) => Math.max(0, daysBetween(c.dateReported!, c.resolutionDate!)));
}

export function computeRecoveryKpis(
  scoped: DerivedCase[],
  all: DerivedCase[],
  range: DateRange,
): RecoveryKpis {
  const resolved = resolvedInRange(scoped, range);
  const recovered = resolved.filter((c) => c.amountRecovered > 0);
  const revenueRecovered = sumRecovered(recovered);

  // Everything closed without collecting is realized loss, not a neutral event.
  const lost = resolved.filter(
    (c) =>
      c.amountRecovered === 0 &&
      (c.resolutionStatus === ResolutionStatus.WRITTEN_OFF ||
        c.resolutionStatus === ResolutionStatus.RESOLVED_NO_CHARGE),
  );

  const eligible = sumAtRisk(resolved);
  const recoveryRate = eligible > 0 ? revenueRecovered / eligible : null;

  const durations = resolutionDurations(resolved);
  const averageResolutionDays = mean(durations);
  const medianResolutionDays = median(durations);

  const prior = previousPeriod(range);
  let revenueRecoveredDelta: Delta | null = null;
  let casesResolvedDelta: Delta | null = null;
  let recoveryRateDelta: Delta | null = null;
  let resolutionTimeDelta: Delta | null = null;

  if (prior) {
    const priorResolved = resolvedInRange(all, prior);
    const priorRecovered = sumRecovered(priorResolved);
    const priorEligible = sumAtRisk(priorResolved);
    const priorRate = priorEligible > 0 ? priorRecovered / priorEligible : 0;
    const priorDuration = mean(resolutionDurations(priorResolved)) ?? 0;

    revenueRecoveredDelta = makeDelta(revenueRecovered, priorRecovered, true);
    casesResolvedDelta = makeDelta(resolved.length, priorResolved.length, true);
    recoveryRateDelta = makeDelta((recoveryRate ?? 0) * 100, priorRate * 100, true);
    // Faster resolution is better, so lower wins.
    resolutionTimeDelta = makeDelta(averageResolutionDays ?? 0, priorDuration, false);
  }

  return {
    revenueRecovered,
    casesResolved: resolved.length,
    recoveryRate,
    averageResolutionDays,
    medianResolutionDays,
    lostRevenue: sumAtRisk(lost),
    lostCases: lost.length,
    revenueRecoveredDelta,
    casesResolvedDelta,
    recoveryRateDelta,
    resolutionTimeDelta,
  };
}

/**
 * Total open value across ALL cases, ignoring the date range.
 *
 * Shown as secondary context on the primary KPI when the selected window hides
 * open cases — otherwise a manager on "This week" would read a reassuring
 * number while older cases quietly rot outside the window.
 */
export function totalOpenAllTime(all: DerivedCase[]): { value: number; count: number } {
  const open = unresolved(all);
  return { value: sumAtRisk(open), count: open.length };
}
