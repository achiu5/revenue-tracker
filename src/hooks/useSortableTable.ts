/**
 * Sorting for the case tables.
 *
 * Sort keys are semantic ("oldest", "amount") rather than column names, so the
 * sort menu and the column headers can drive the same state.
 */

import { useCallback, useMemo, useState } from 'react';
import type { DerivedCase } from '@/types/case';
import { CASE_TYPE_LABELS } from '@/selectors/breakdowns';

export const SortKey = {
  PRIORITY: 'PRIORITY',
  OLDEST: 'OLDEST',
  NEWEST: 'NEWEST',
  AMOUNT_DESC: 'AMOUNT_DESC',
  AMOUNT_ASC: 'AMOUNT_ASC',
  CASE_TYPE: 'CASE_TYPE',
  NAME: 'NAME',
  RESOLVED_RECENT: 'RESOLVED_RECENT',
} as const;
export type SortKey = (typeof SortKey)[keyof typeof SortKey];

export const SORT_LABELS: Record<SortKey, string> = {
  PRIORITY: 'Priority',
  OLDEST: 'Oldest first',
  NEWEST: 'Newest first',
  AMOUNT_DESC: 'Highest amount',
  AMOUNT_ASC: 'Lowest amount',
  CASE_TYPE: 'Case type',
  NAME: 'Guest name',
  RESOLVED_RECENT: 'Recently resolved',
};

/** Cases with no date sort to the end regardless of direction — they need triage, not ranking. */
function byDate(a: Date | null, b: Date | null, direction: 1 | -1): number {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return (a.getTime() - b.getTime()) * direction;
}

const COMPARATORS: Record<SortKey, (a: DerivedCase, b: DerivedCase) => number> = {
  PRIORITY: (a, b) => b.priorityScore - a.priorityScore || (b.daysOpen ?? 0) - (a.daysOpen ?? 0),
  OLDEST: (a, b) => byDate(a.dateReported, b.dateReported, 1),
  NEWEST: (a, b) => byDate(a.dateReported, b.dateReported, -1),
  AMOUNT_DESC: (a, b) => b.amountAtRisk - a.amountAtRisk,
  AMOUNT_ASC: (a, b) => a.amountAtRisk - b.amountAtRisk,
  CASE_TYPE: (a, b) =>
    CASE_TYPE_LABELS[a.caseType].localeCompare(CASE_TYPE_LABELS[b.caseType]) ||
    (b.daysOpen ?? 0) - (a.daysOpen ?? 0),
  NAME: (a, b) => a.displayName.localeCompare(b.displayName),
  RESOLVED_RECENT: (a, b) => byDate(a.resolutionDate, b.resolutionDate, -1),
};

export function useSortableTable(
  cases: DerivedCase[],
  initial: SortKey = SortKey.PRIORITY,
): {
  sorted: DerivedCase[];
  sortKey: SortKey;
  setSortKey: (key: SortKey) => void;
} {
  const [sortKey, setSortKey] = useState<SortKey>(initial);

  const sorted = useMemo(() => {
    // caseId is the final tiebreaker so ordering never shuffles between renders.
    return [...cases].sort(
      (a, b) => COMPARATORS[sortKey](a, b) || a.caseId.localeCompare(b.caseId),
    );
  }, [cases, sortKey]);

  return { sorted, sortKey, setSortKey: useCallback((k: SortKey) => setSortKey(k), []) };
}
