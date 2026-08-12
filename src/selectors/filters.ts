/**
 * The filter model and the single `applyFilters` implementation.
 *
 * Every page and every KPI reads from the same filtered set, which is what
 * keeps a number in a card and a number in a table from disagreeing.
 */

import {
  AGING_BUCKET_ORDER,
  AgingBucket,
  CaseType,
  ChargeStatus,
  DerivedCase,
  GuestStatus,
  ResolutionStatus,
  WorkState,
} from '@/types/case';
import { addDays, isWithin, startOfDay, startOfMonth, startOfWeek, today } from '@/utils/date';

// ---------------------------------------------------------------------------
// Date range
// ---------------------------------------------------------------------------

export const RangePreset = {
  THIS_WEEK: 'THIS_WEEK',
  THIS_MONTH: 'THIS_MONTH',
  LAST_30: 'LAST_30',
  LAST_90: 'LAST_90',
  ALL_TIME: 'ALL_TIME',
  CUSTOM: 'CUSTOM',
} as const;
export type RangePreset = (typeof RangePreset)[keyof typeof RangePreset];

export const RANGE_PRESET_LABELS: Record<RangePreset, string> = {
  THIS_WEEK: 'This week',
  THIS_MONTH: 'This month',
  LAST_30: 'Last 30 days',
  LAST_90: 'Last 90 days',
  ALL_TIME: 'All time',
  CUSTOM: 'Custom',
};

export interface DateRange {
  from: Date;
  to: Date;
  preset: RangePreset;
}

/** The earliest date we consider "all time". Predates any tracker data. */
const EPOCH = new Date(2000, 0, 1);

export function resolvePreset(preset: RangePreset, now: Date = today()): DateRange {
  switch (preset) {
    case RangePreset.THIS_WEEK:
      return { from: startOfWeek(now), to: now, preset };
    case RangePreset.THIS_MONTH:
      return { from: startOfMonth(now), to: now, preset };
    case RangePreset.LAST_30:
      return { from: addDays(now, -29), to: now, preset };
    case RangePreset.LAST_90:
      return { from: addDays(now, -89), to: now, preset };
    case RangePreset.ALL_TIME:
      return { from: EPOCH, to: now, preset };
    case RangePreset.CUSTOM:
      return { from: addDays(now, -29), to: now, preset };
  }
}

/**
 * The equal-length window immediately preceding `range`, used for every
 * period-over-period delta.
 *
 * For ALL_TIME there is no meaningful prior period, so this returns null and
 * the KPI cards omit their delta rather than inventing one.
 */
export function previousPeriod(range: DateRange): DateRange | null {
  if (range.preset === RangePreset.ALL_TIME) return null;
  const days = Math.max(
    1,
    Math.round((startOfDay(range.to).getTime() - startOfDay(range.from).getTime()) / 86_400_000) + 1,
  );
  return {
    from: addDays(range.from, -days),
    to: addDays(range.from, -1),
    preset: RangePreset.CUSTOM,
  };
}

// ---------------------------------------------------------------------------
// Filter state
// ---------------------------------------------------------------------------

export const ResolutionScope = {
  /** Only cases still carrying revenue at risk. */
  UNRESOLVED: 'UNRESOLVED',
  /** Only terminal cases. */
  RESOLVED: 'RESOLVED',
  ALL: 'ALL',
} as const;
export type ResolutionScope = (typeof ResolutionScope)[keyof typeof ResolutionScope];

export interface CaseFilters {
  range: DateRange;
  /** Empty array means "no restriction" for every multi-select below. */
  caseTypes: CaseType[];
  chargeStatuses: ChargeStatus[];
  guestStatuses: GuestStatus[];
  workStates: WorkState[];
  agingBuckets: AgingBucket[];
  resolutionStatuses: ResolutionStatus[];
  scope: ResolutionScope;
  /** Free-text, matched across name, ticket, folio, notes and case id. */
  search: string;
  /** Only show records carrying a data-quality flag. */
  onlyFlagged: boolean;
}

export function defaultFilters(preset: RangePreset = RangePreset.LAST_30): CaseFilters {
  return {
    range: resolvePreset(preset),
    caseTypes: [],
    chargeStatuses: [],
    guestStatuses: [],
    workStates: [],
    agingBuckets: [],
    resolutionStatuses: [],
    scope: ResolutionScope.ALL,
    search: '',
    onlyFlagged: false,
  };
}

/** True when anything beyond the date range is narrowing the set. */
export function hasActiveFilters(f: CaseFilters): boolean {
  return (
    f.caseTypes.length > 0 ||
    f.chargeStatuses.length > 0 ||
    f.guestStatuses.length > 0 ||
    f.workStates.length > 0 ||
    f.agingBuckets.length > 0 ||
    f.resolutionStatuses.length > 0 ||
    f.search.trim() !== '' ||
    f.onlyFlagged
  );
}

/** Count of active non-range filters, for the "Clear (3)" affordance. */
export function activeFilterCount(f: CaseFilters): number {
  return (
    f.caseTypes.length +
    f.chargeStatuses.length +
    f.guestStatuses.length +
    f.workStates.length +
    f.agingBuckets.length +
    f.resolutionStatuses.length +
    (f.search.trim() ? 1 : 0) +
    (f.onlyFlagged ? 1 : 0)
  );
}

// ---------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------

function matchesSearch(c: DerivedCase, query: string): boolean {
  if (!query) return true;
  const q = query.toLowerCase().trim();
  // Support quoted exact-ish matching for folio lookups.
  const haystack = [
    c.caseId,
    c.guestName,
    c.reservationName,
    c.ticketName,
    c.ticketNumber,
    c.folio,
    c.notes,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  // Every whitespace-separated term must appear, so "camry open" narrows.
  return q.split(/\s+/).every((term) => haystack.includes(term));
}

/**
 * Whether a case falls inside the range.
 *
 * Cases are cohorted by `dateReported` — "the leakage that occurred in this
 * window". Recovered-revenue metrics deliberately use `resolutionDate` instead
 * and are computed separately in kpis.ts.
 */
export function inRange(c: DerivedCase, range: DateRange): boolean {
  // A case with no readable date can never be excluded by a range filter, or
  // it would silently vanish from every view and its dollars with it.
  if (!c.dateReported) return range.preset === RangePreset.ALL_TIME;
  return isWithin(c.dateReported, range.from, range.to);
}

/** The one place filtering happens. */
export function applyFilters(cases: DerivedCase[], f: CaseFilters): DerivedCase[] {
  return cases.filter((c) => {
    if (!inRange(c, f.range)) return false;

    if (f.scope === ResolutionScope.UNRESOLVED && !c.isUnresolved) return false;
    if (f.scope === ResolutionScope.RESOLVED && c.isUnresolved) return false;

    if (f.caseTypes.length && !f.caseTypes.includes(c.caseType)) return false;
    if (f.chargeStatuses.length && !f.chargeStatuses.includes(c.chargeStatus)) return false;
    if (f.guestStatuses.length && !f.guestStatuses.includes(c.guestStatus)) return false;
    if (f.workStates.length && !f.workStates.includes(c.workState)) return false;
    if (f.resolutionStatuses.length && !f.resolutionStatuses.includes(c.resolutionStatus)) {
      return false;
    }
    if (f.agingBuckets.length) {
      if (!c.agingBucket || !f.agingBuckets.includes(c.agingBucket)) return false;
    }
    if (f.onlyFlagged && !c.hasQualityIssue) return false;

    return matchesSearch(c, f.search);
  });
}

// ---------------------------------------------------------------------------
// URL serialization — makes every filtered view linkable and makes
// "click a KPI to drill into the table" a plain navigation.
// ---------------------------------------------------------------------------

const LIST_KEYS = [
  ['type', 'caseTypes'],
  ['charge', 'chargeStatuses'],
  ['guest', 'guestStatuses'],
  ['work', 'workStates'],
  ['age', 'agingBuckets'],
  ['status', 'resolutionStatuses'],
] as const;

export function filtersToParams(f: CaseFilters): URLSearchParams {
  const params = new URLSearchParams();
  params.set('preset', f.range.preset);
  if (f.range.preset === RangePreset.CUSTOM) {
    params.set('from', f.range.from.toISOString().slice(0, 10));
    params.set('to', f.range.to.toISOString().slice(0, 10));
  }
  for (const [key, field] of LIST_KEYS) {
    const values = f[field] as string[];
    if (values.length) params.set(key, values.join(','));
  }
  if (f.scope !== ResolutionScope.ALL) params.set('scope', f.scope);
  if (f.search.trim()) params.set('q', f.search.trim());
  if (f.onlyFlagged) params.set('flagged', '1');
  return params;
}

/** Parse defensively — an unknown enum value in a shared link is ignored. */
export function paramsToFilters(params: URLSearchParams): CaseFilters {
  const base = defaultFilters();

  const preset = params.get('preset') as RangePreset | null;
  if (preset && preset in RANGE_PRESET_LABELS) {
    base.range = resolvePreset(preset);
    if (preset === RangePreset.CUSTOM) {
      const from = params.get('from');
      const to = params.get('to');
      if (from) base.range.from = new Date(`${from}T00:00:00`);
      if (to) base.range.to = new Date(`${to}T00:00:00`);
    }
  }

  const validators: Record<string, readonly string[]> = {
    caseTypes: Object.values(CaseType),
    chargeStatuses: Object.values(ChargeStatus),
    guestStatuses: Object.values(GuestStatus),
    workStates: Object.values(WorkState),
    agingBuckets: AGING_BUCKET_ORDER,
    resolutionStatuses: Object.values(ResolutionStatus),
  };

  for (const [key, field] of LIST_KEYS) {
    const raw = params.get(key);
    if (!raw) continue;
    const allowed = validators[field];
    const values = raw.split(',').filter((v) => allowed.includes(v));
    (base[field] as string[]) = values;
  }

  const scope = params.get('scope') as ResolutionScope | null;
  if (scope && scope in ResolutionScope) base.scope = scope;

  base.search = params.get('q') ?? '';
  base.onlyFlagged = params.get('flagged') === '1';

  return base;
}
