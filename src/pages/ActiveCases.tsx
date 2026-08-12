/**
 * Active Cases — the operational work queue.
 *
 * This replaces the day-to-day function of the Excel tracker. It is one
 * unified table across both case types, with the filters an agent actually
 * reaches for and a detail drawer for resolving.
 */

import { useMemo, useState } from 'react';
import type { DerivedCase } from '@/types/case';
import { CaseType, ChargeStatus, GuestStatus, WorkState, AGING_BUCKET_ORDER } from '@/types/case';
import { useCases } from '@/hooks/useCases';
import { useFilters } from '@/hooks/useFilters';
import { SORT_LABELS, SortKey, useSortableTable } from '@/hooks/useSortableTable';
import {
  RangePreset,
  ResolutionScope,
  activeFilterCount,
  applyFilters,
} from '@/selectors/filters';
import { sumAtRisk } from '@/selectors/kpis';
import { CASE_TYPE_LABELS, WORK_STATE_LABELS } from '@/selectors/breakdowns';
import { formatCurrency } from '@/utils/money';
import { PageHeader } from '@/components/layout/AppLayout';
import { Card } from '@/components/ui/Card';
import { DateRangePicker } from '@/components/ui/DateRangePicker';
import { MultiSelect, Select, type FilterOption } from '@/components/ui/Dropdown';
import { SearchInput } from '@/components/ui/SearchInput';
import { EmptyState, ErrorState, TableSkeleton } from '@/components/ui/States';
import { CaseTable, type ColumnId } from '@/components/case/CaseTable';
import { CaseDrawer } from '@/components/case/CaseDrawer';
import { IconAlert, IconCheck, IconSearch } from '@/components/ui/Icons';

const COLUMNS: ColumnId[] = [
  'type',
  'date',
  'age',
  'name',
  'reservation',
  'ticket',
  'folio',
  'guest',
  'work',
  'amount',
];

export function ActiveCasesPage() {
  const { cases, state, error, refresh } = useCases();
  // The work queue defaults to all time: a case that fell outside the last 30
  // days is exactly the one most at risk of being forgotten.
  const { filters, patch, setRange, toggle, clear } = useFilters(
    RangePreset.ALL_TIME,
    ResolutionScope.UNRESOLVED,
  );
  const [selected, setSelected] = useState<DerivedCase | null>(null);

  const scoped = useMemo(() => applyFilters(cases, filters), [cases, filters]);
  const { sorted, sortKey, setSortKey } = useSortableTable(scoped, SortKey.PRIORITY);

  const totalAtRisk = useMemo(
    () => sumAtRisk(sorted.filter((c) => c.isUnresolved)),
    [sorted],
  );

  /**
   * Option counts are computed against the set filtered by *everything else*,
   * so a count never reads zero for an option you could still usefully pick.
   */
  const counts = useMemo(() => {
    const withoutType = applyFilters(cases, { ...filters, caseTypes: [] });
    const withoutWork = applyFilters(cases, { ...filters, workStates: [] });
    const withoutGuest = applyFilters(cases, { ...filters, guestStatuses: [] });
    const withoutCharge = applyFilters(cases, { ...filters, chargeStatuses: [] });
    const withoutAge = applyFilters(cases, { ...filters, agingBuckets: [] });

    const tally = <T extends string>(list: DerivedCase[], key: (c: DerivedCase) => T | null) => {
      const map = new Map<T, number>();
      for (const c of list) {
        const value = key(c);
        if (value) map.set(value, (map.get(value) ?? 0) + 1);
      }
      return map;
    };

    return {
      type: tally(withoutType, (c) => c.caseType),
      work: tally(withoutWork, (c) => c.workState),
      guest: tally(withoutGuest, (c) => c.guestStatus),
      charge: tally(withoutCharge, (c) => c.chargeStatus),
      age: tally(withoutAge, (c) => c.agingBucket),
    };
  }, [cases, filters]);

  const typeOptions: FilterOption<CaseType>[] = [
    {
      value: CaseType.MISSED_PARKING,
      label: CASE_TYPE_LABELS.MISSED_PARKING,
      count: counts.type.get(CaseType.MISSED_PARKING) ?? 0,
      swatch: 'var(--series-missed)',
    },
    {
      value: CaseType.HOT_TICKET,
      label: CASE_TYPE_LABELS.HOT_TICKET,
      count: counts.type.get(CaseType.HOT_TICKET) ?? 0,
      swatch: 'var(--series-hot)',
    },
  ];

  const workOptions: FilterOption<WorkState>[] = (
    [WorkState.NEEDS_MATCH, WorkState.NEEDS_CHARGE, WorkState.NEEDS_REVERSAL] as const
  ).map((value) => ({
    value,
    label: WORK_STATE_LABELS[value],
    count: counts.work.get(value) ?? 0,
  }));

  const guestOptions: FilterOption<GuestStatus>[] = (
    [GuestStatus.IN_HOUSE, GuestStatus.CHECKED_OUT, GuestStatus.UNKNOWN] as const
  ).map((value) => ({
    value,
    label:
      value === GuestStatus.IN_HOUSE
        ? 'In house'
        : value === GuestStatus.CHECKED_OUT
          ? 'Checked out'
          : 'Unknown',
    count: counts.guest.get(value) ?? 0,
  }));

  const chargeOptions: FilterOption<ChargeStatus>[] = (
    [ChargeStatus.NOT_CHARGED, ChargeStatus.CHARGED, ChargeStatus.REVERSED, ChargeStatus.UNKNOWN] as const
  ).map((value) => ({
    value,
    label:
      value === ChargeStatus.NOT_CHARGED
        ? 'Not charged'
        : value === ChargeStatus.CHARGED
          ? 'Charged'
          : value === ChargeStatus.REVERSED
            ? 'Reversed'
            : 'Unknown',
    count: counts.charge.get(value) ?? 0,
  }));

  const ageOptions: FilterOption<string>[] = AGING_BUCKET_ORDER.map((bucket) => ({
    value: bucket,
    label: bucket,
    count: counts.age.get(bucket) ?? 0,
  }));

  const filterCount = activeFilterCount(filters);
  const flaggedCount = useMemo(() => cases.filter((c) => c.hasQualityIssue).length, [cases]);

  if (state === 'error' && error) {
    return (
      <>
        <PageHeader title="Active cases" />
        <div className="page">
          <Card>
            <ErrorState
              title={error.message}
              detail={error.detail}
              retryable={error.retryable}
              onRetry={() => void refresh()}
            />
          </Card>
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Active cases"
        subtitle="Unresolved missed parking and hot tickets"
        actions={<DateRangePicker range={filters.range} onChange={setRange} />}
      />

      <div className="page">
        <div className="filterbar">
          <SearchInput
            value={filters.search}
            onChange={(search) => patch({ search })}
            placeholder="Search cases…"
            autoFocusKey="/"
          />

          <div className="filterbar__divider" />

          <div className="segmented" role="group" aria-label="Resolution scope">
            {(
              [
                [ResolutionScope.UNRESOLVED, 'Open'],
                [ResolutionScope.RESOLVED, 'Resolved'],
                [ResolutionScope.ALL, 'All'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className="segmented__item"
                aria-pressed={filters.scope === value}
                onClick={() => patch({ scope: value })}
              >
                {label}
              </button>
            ))}
          </div>

          <MultiSelect
            label="Type"
            options={typeOptions}
            selected={filters.caseTypes}
            onToggle={(v) => toggle('caseTypes', v)}
            onClear={() => patch({ caseTypes: [] })}
          />
          <MultiSelect
            label="Action"
            options={workOptions}
            selected={filters.workStates}
            onToggle={(v) => toggle('workStates', v)}
            onClear={() => patch({ workStates: [] })}
          />
          <MultiSelect
            label="Guest"
            options={guestOptions}
            selected={filters.guestStatuses}
            onToggle={(v) => toggle('guestStatuses', v)}
            onClear={() => patch({ guestStatuses: [] })}
          />
          <MultiSelect
            label="Charge"
            options={chargeOptions}
            selected={filters.chargeStatuses}
            onToggle={(v) => toggle('chargeStatuses', v)}
            onClear={() => patch({ chargeStatuses: [] })}
          />
          <MultiSelect
            label="Age"
            options={ageOptions}
            selected={filters.agingBuckets}
            onToggle={(v) => toggle('agingBuckets', v as never)}
            onClear={() => patch({ agingBuckets: [] })}
          />

          {flaggedCount > 0 && (
            <button
              type="button"
              className="btn"
              aria-pressed={filters.onlyFlagged}
              onClick={() => patch({ onlyFlagged: !filters.onlyFlagged })}
              style={
                filters.onlyFlagged
                  ? {
                      background: 'var(--status-warning-bg)',
                      borderColor: 'var(--status-warning)',
                      color: 'var(--status-warning-text)',
                    }
                  : undefined
              }
              title="Records with missing folios, unreadable dates, or possible duplicates"
            >
              <IconAlert size={13} />
              Needs review
              <span className="dropdown__trigger-count">{flaggedCount}</span>
            </button>
          )}

          {filterCount > 0 && (
            <button type="button" className="btn btn--ghost" onClick={clear}>
              Clear ({filterCount})
            </button>
          )}

          <div className="filterbar__spacer" />

          <Select
            align="right"
            label="Sort"
            value={sortKey}
            options={(
              [
                SortKey.PRIORITY,
                SortKey.OLDEST,
                SortKey.NEWEST,
                SortKey.AMOUNT_DESC,
                SortKey.AMOUNT_ASC,
                SortKey.CASE_TYPE,
                SortKey.NAME,
              ] as const
            ).map((value) => ({ value, label: SORT_LABELS[value] }))}
            onChange={setSortKey}
          />
        </div>

        <Card
          flush
          title={`${sorted.length.toLocaleString()} ${
            sorted.length === 1 ? 'case' : 'cases'
          }`}
          subtitle={
            totalAtRisk > 0
              ? `${formatCurrency(totalAtRisk)} at risk in this view`
              : 'No unresolved exposure in this view'
          }
        >
          {state === 'loading' ? (
            <TableSkeleton rows={10} columns={8} />
          ) : sorted.length === 0 ? (
            filterCount > 0 ? (
              <EmptyState
                icon={<IconSearch size={24} />}
                title="No cases match these filters"
                body="Try widening the date range or clearing a filter."
                action={
                  <button type="button" className="btn" onClick={clear}>
                    Clear filters
                  </button>
                }
              />
            ) : (
              <EmptyState
                icon={<IconCheck size={24} />}
                title="Nothing outstanding"
                body="Every valet charge in this period has been posted or closed. New cases will appear here as they are reported."
              />
            )
          ) : (
            <CaseTable
              cases={sorted}
              columns={COLUMNS}
              onRowClick={setSelected}
              selectedId={selected?.caseId}
              sortKey={sortKey}
              onSortChange={setSortKey}
            />
          )}
        </Card>
      </div>

      <CaseDrawer case={selected} onClose={() => setSelected(null)} />
    </>
  );
}
