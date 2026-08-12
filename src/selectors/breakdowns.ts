/**
 * Categorical and aging breakdowns.
 */

import {
  AGING_BUCKET_ORDER,
  AgingBucket,
  CaseType,
  DerivedCase,
  WorkState,
} from '@/types/case';
import { roundCents } from '@/utils/money';
import { sumAtRisk, unresolved } from './kpis';

export const CASE_TYPE_LABELS: Record<CaseType, string> = {
  MISSED_PARKING: 'Missed Parking',
  HOT_TICKET: 'Hot Tickets',
};

export const WORK_STATE_LABELS: Record<WorkState, string> = {
  NEEDS_MATCH: 'Needs match',
  NEEDS_CHARGE: 'Needs charge',
  NEEDS_REVERSAL: 'Needs reversal',
  RESOLVED: 'Resolved',
};

export interface CategoryRow {
  key: CaseType;
  label: string;
  amount: number;
  cases: number;
  /** Share of total at-risk dollars, 0-1. */
  share: number;
  averageAmount: number;
  /** Mean days open for this category's open cases. */
  averageAge: number | null;
}

/**
 * At-risk dollars and case counts per case type.
 *
 * Both measures are returned together because the interesting insight is
 * usually the divergence: hot tickets are often fewer cases but a larger share
 * of dollars, or vice versa. A chart showing only one measure hides that.
 */
export function categoryBreakdown(cases: DerivedCase[]): CategoryRow[] {
  const open = unresolved(cases);
  const total = sumAtRisk(open);

  return (Object.keys(CASE_TYPE_LABELS) as CaseType[]).map((key) => {
    const rows = open.filter((c) => c.caseType === key);
    const amount = sumAtRisk(rows);
    const ages = rows.map((c) => c.daysOpen).filter((n): n is number => n != null);

    return {
      key,
      label: CASE_TYPE_LABELS[key],
      amount,
      cases: rows.length,
      share: total > 0 ? amount / total : 0,
      averageAmount: rows.length ? roundCents(amount / rows.length) : 0,
      averageAge: ages.length ? ages.reduce((a, b) => a + b, 0) / ages.length : null,
    };
  });
}

export interface AgingRow {
  bucket: AgingBucket;
  label: string;
  cases: number;
  amount: number;
  /** 0-4, used to step the sequential ramp so older reads darker. */
  severityIndex: number;
  missedParkingCases: number;
  hotTicketCases: number;
}

/**
 * Open cases grouped into aging buckets.
 *
 * Always returns every bucket, including empty ones — a gap in the x-axis is
 * information ("nothing is sitting at 15+ days") and dropping empty buckets
 * would make two charts of the same data have different shapes.
 */
export function agingBreakdown(cases: DerivedCase[]): AgingRow[] {
  const open = unresolved(cases);

  return AGING_BUCKET_ORDER.map((bucket, index) => {
    const rows = open.filter((c) => c.agingBucket === bucket);
    return {
      bucket,
      label: bucket,
      cases: rows.length,
      amount: sumAtRisk(rows),
      severityIndex: index,
      missedParkingCases: rows.filter((c) => c.caseType === CaseType.MISSED_PARKING).length,
      hotTicketCases: rows.filter((c) => c.caseType === CaseType.HOT_TICKET).length,
    };
  });
}

export interface WorkStateRow {
  state: WorkState;
  label: string;
  cases: number;
  amount: number;
}

/** What physical action the open backlog is waiting on. */
export function workStateBreakdown(cases: DerivedCase[]): WorkStateRow[] {
  const open = unresolved(cases);
  const states: WorkState[] = [
    WorkState.NEEDS_MATCH,
    WorkState.NEEDS_CHARGE,
    WorkState.NEEDS_REVERSAL,
  ];

  return states.map((state) => {
    const rows = open.filter((c) => c.workState === state);
    return {
      state,
      label: WORK_STATE_LABELS[state],
      cases: rows.length,
      amount: sumAtRisk(rows),
    };
  });
}

/**
 * The priority queue: open cases ordered by how much they need attention.
 *
 * Ties on score break to the older case, then to the larger dollar amount, so
 * the ordering is fully deterministic and does not shuffle between renders.
 */
export function priorityQueue(cases: DerivedCase[], limit?: number): DerivedCase[] {
  const sorted = unresolved(cases).sort((a, b) => {
    if (b.priorityScore !== a.priorityScore) return b.priorityScore - a.priorityScore;
    const ageDiff = (b.daysOpen ?? 0) - (a.daysOpen ?? 0);
    if (ageDiff !== 0) return ageDiff;
    if (b.amountAtRisk !== a.amountAtRisk) return b.amountAtRisk - a.amountAtRisk;
    return a.caseId.localeCompare(b.caseId);
  });

  return limit ? sorted.slice(0, limit) : sorted;
}

export interface ResolutionMethodRow {
  label: string;
  cases: number;
  amount: number;
  recovered: number;
}

/** How resolved cases actually ended, for the Completed page. */
export function resolutionMethodBreakdown(resolved: DerivedCase[]): ResolutionMethodRow[] {
  const labels: Record<string, string> = {
    RESOLVED_CHARGED: 'Charged to folio',
    RESOLVED_NO_CHARGE: 'Closed — no charge due',
    DUPLICATE: 'Duplicate record',
    WRITTEN_OFF: 'Written off',
  };

  return Object.entries(labels)
    .map(([status, label]) => {
      const rows = resolved.filter((c) => c.resolutionStatus === status);
      return {
        label,
        cases: rows.length,
        amount: sumAtRisk(rows),
        recovered: roundCents(rows.reduce((t, c) => t + c.amountRecovered, 0)),
      };
    })
    .filter((row) => row.cases > 0);
}
