/**
 * Filter state, synchronized to the URL query string.
 *
 * Putting filters in the URL is what makes "click a KPI, land on a filtered
 * table" a plain navigation instead of cross-page state plumbing — and it means
 * a manager can paste a link to exactly what they are looking at.
 */

import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { CaseFilters, ResolutionScope } from '@/selectors/filters';
import {
  RangePreset,
  filtersToParams,
  paramsToFilters,
  resolvePreset,
} from '@/selectors/filters';
import type { DateRange } from '@/selectors/filters';

export interface UseFiltersResult {
  filters: CaseFilters;
  setFilters: (next: CaseFilters) => void;
  /** Merge a partial update. */
  patch: (partial: Partial<CaseFilters>) => void;
  setRange: (range: DateRange) => void;
  setPreset: (preset: RangePreset) => void;
  /** Add or remove one value from a multi-select filter. */
  toggle: <K extends keyof CaseFilters>(
    key: K,
    value: CaseFilters[K] extends Array<infer T> ? T : never,
  ) => void;
  clear: () => void;
}

export function useFilters(
  defaultPreset: RangePreset = RangePreset.LAST_30,
  defaultScope?: ResolutionScope,
): UseFiltersResult {
  const [params, setParams] = useSearchParams();

  const filters = useMemo(() => {
    const parsed = paramsToFilters(params);
    // Honour the page's defaults only where the URL says nothing — a shared
    // link must always win over the page's opinion.
    if (!params.get('preset')) parsed.range = resolvePreset(defaultPreset);
    if (!params.get('scope') && defaultScope) parsed.scope = defaultScope;
    return parsed;
  }, [params, defaultPreset, defaultScope]);

  const setFilters = useCallback(
    (next: CaseFilters) => {
      // `replace` keeps filter tweaks out of the back-button history; only page
      // navigation should create history entries.
      setParams(filtersToParams(next), { replace: true });
    },
    [setParams],
  );

  const patch = useCallback(
    (partial: Partial<CaseFilters>) => setFilters({ ...filters, ...partial }),
    [filters, setFilters],
  );

  const setRange = useCallback((range: DateRange) => patch({ range }), [patch]);

  const setPreset = useCallback(
    (preset: RangePreset) => patch({ range: resolvePreset(preset) }),
    [patch],
  );

  const toggle = useCallback(
    (key: keyof CaseFilters, value: unknown) => {
      const current = filters[key];
      if (!Array.isArray(current)) return;
      const list = current as unknown[];
      const next = list.includes(value)
        ? list.filter((v) => v !== value)
        : [...list, value];
      patch({ [key]: next } as Partial<CaseFilters>);
    },
    [filters, patch],
  ) as UseFiltersResult['toggle'];

  const clear = useCallback(() => {
    // Preserve the range; clearing filters should not also reset the period.
    setFilters({
      ...filters,
      caseTypes: [],
      chargeStatuses: [],
      guestStatuses: [],
      workStates: [],
      agingBuckets: [],
      resolutionStatuses: [],
      search: '',
      onlyFlagged: false,
    });
  }, [filters, setFilters]);

  return { filters, setFilters, patch, setRange, setPreset, toggle, clear };
}
