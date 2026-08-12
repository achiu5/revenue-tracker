/**
 * Completed / Recovered.
 *
 * The Excel workbook has no Completed sheet today, so this page is also the
 * argument for adding one: it shows what becomes measurable the moment
 * resolution dates and recovered amounts are recorded.
 */

import { useMemo, useState } from 'react';
import type { DerivedCase } from '@/types/case';
import { useCases } from '@/hooks/useCases';
import { useFilters } from '@/hooks/useFilters';
import { SORT_LABELS, SortKey, useSortableTable } from '@/hooks/useSortableTable';
import {
  RANGE_PRESET_LABELS,
  RangePreset,
  applyFilters,
} from '@/selectors/filters';
import { computeRecoveryKpis, resolvedInRange } from '@/selectors/kpis';
import { resolutionMethodBreakdown } from '@/selectors/breakdowns';
import { autoGranularity, buildTimeSeries } from '@/selectors/timeseries';
import { resolutionTimeTrend } from '@/selectors/trends';
import { formatCurrency, formatCurrencyWhole, formatPercent } from '@/utils/money';
import { PageHeader } from '@/components/layout/AppLayout';
import { Card } from '@/components/ui/Card';
import { KpiCard } from '@/components/ui/KpiCard';
import { DateRangePicker } from '@/components/ui/DateRangePicker';
import { Select } from '@/components/ui/Dropdown';
import { SearchInput } from '@/components/ui/SearchInput';
import {
  ChartSkeleton,
  EmptyState,
  ErrorState,
  KpiSkeleton,
  TableSkeleton,
} from '@/components/ui/States';
import {
  RecoveredOverTimeChart,
  ResolutionTimeChart,
} from '@/components/charts/RecoveryChart';
import { CaseTable, type ColumnId } from '@/components/case/CaseTable';
import { CaseDrawer } from '@/components/case/CaseDrawer';
import { IconClock } from '@/components/ui/Icons';

const COLUMNS: ColumnId[] = [
  'type',
  'date',
  'resolved',
  'age',
  'name',
  'ticket',
  'folio',
  'amount',
  'recovered',
  'status',
];

export function CompletedPage() {
  const { cases, state, error, refresh } = useCases();
  const { filters, patch, setRange } = useFilters(RangePreset.LAST_30);
  const [selected, setSelected] = useState<DerivedCase | null>(null);

  // Completed cohorts on resolution date, not report date: this page is about
  // work finished in the window, whenever the case originally arrived.
  const resolved = useMemo(() => {
    const searchFiltered = applyFilters(cases, {
      ...filters,
      range: { ...filters.range, preset: RangePreset.ALL_TIME },
    });
    return resolvedInRange(searchFiltered, filters.range);
  }, [cases, filters]);

  const kpis = useMemo(
    () => computeRecoveryKpis(cases, cases, filters.range),
    [cases, filters.range],
  );

  const series = useMemo(
    () => buildTimeSeries(cases, filters.range, autoGranularity(filters.range)),
    [cases, filters.range],
  );

  const resolutionTrend = useMemo(
    () => resolutionTimeTrend(cases, filters.range),
    [cases, filters.range],
  );

  const methods = useMemo(() => resolutionMethodBreakdown(resolved), [resolved]);

  const { sorted, sortKey, setSortKey } = useSortableTable(
    resolved,
    SortKey.RESOLVED_RECENT,
  );

  const isLoading = state === 'loading';
  const periodLabel = RANGE_PRESET_LABELS[filters.range.preset];

  if (state === 'error' && error) {
    return (
      <>
        <PageHeader title="Completed" />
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
        title="Completed"
        subtitle={`Resolved cases and recovered revenue · ${periodLabel}`}
        actions={<DateRangePicker range={filters.range} onChange={setRange} />}
      />

      <div className="page">
        <div className="kpi-grid kpi-grid--4">
          {isLoading ? (
            <KpiSkeleton count={4} />
          ) : (
            <>
              <KpiCard
                primary
                label="Revenue recovered"
                value={formatCurrencyWhole(kpis.revenueRecovered)}
                delta={kpis.revenueRecoveredDelta}
                deltaSuffix="vs. prior period"
                swatch="var(--series-recovered)"
                meta={`${kpis.casesResolved} cases closed`}
              />

              <KpiCard
                label="Recovery rate"
                value={formatPercent(kpis.recoveryRate, 1)}
                delta={kpis.recoveryRateDelta}
                deltaFormat="points"
                meta="of at-risk dollars on closed cases"
              />

              <KpiCard
                label="Avg. time to resolution"
                value={
                  kpis.averageResolutionDays != null
                    ? `${kpis.averageResolutionDays.toFixed(1)}d`
                    : '—'
                }
                delta={kpis.resolutionTimeDelta}
                deltaFormat="days"
                meta={
                  kpis.medianResolutionDays != null
                    ? `${kpis.medianResolutionDays.toFixed(1)}d median`
                    : undefined
                }
              />

              <KpiCard
                label="Closed uncollected"
                value={formatCurrencyWhole(kpis.lostRevenue)}
                meta={`${kpis.lostCases} cases · realized loss`}
              />
            </>
          )}
        </div>

        <div className="grid-2-1">
          <Card
            title="Revenue recovered over time"
            subtitle="Dollars collected on cases closed in each period"
          >
            {isLoading ? (
              <ChartSkeleton height={240} />
            ) : (
              <RecoveredOverTimeChart data={series} />
            )}
          </Card>

          <Card
            title="How cases were closed"
            subtitle="Recovered dollars against original exposure"
          >
            {isLoading ? (
              <ChartSkeleton height={180} />
            ) : methods.length === 0 ? (
              <p style={{ fontSize: 'var(--text-sm)', color: 'var(--ink-muted)' }}>
                No cases were closed in this period.
              </p>
            ) : (
              <div style={{ display: 'grid', gap: 'var(--sp-4)' }}>
                {methods.map((row) => (
                  <div key={row.label}>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'baseline',
                        gap: 'var(--sp-3)',
                      }}
                    >
                      <span style={{ fontSize: 'var(--text-sm)', fontWeight: 500 }}>
                        {row.label}
                      </span>
                      <span
                        className="tabular"
                        style={{
                          fontSize: 'var(--text-sm)',
                          fontWeight: 600,
                          color:
                            row.recovered > 0
                              ? 'var(--status-good-text)'
                              : 'var(--ink-muted)',
                        }}
                      >
                        {formatCurrency(row.recovered)}
                      </span>
                    </div>
                    <p
                      style={{
                        fontSize: 'var(--text-xs)',
                        color: 'var(--ink-muted)',
                        marginTop: 2,
                      }}
                    >
                      {row.cases} {row.cases === 1 ? 'case' : 'cases'} ·{' '}
                      {formatCurrency(row.amount)} originally at risk
                    </p>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        <Card
          title="Time to resolution"
          subtitle="Median days from report to close, with the middle 50% of cases"
        >
          {isLoading ? (
            <ChartSkeleton height={220} />
          ) : (
            <ResolutionTimeChart data={resolutionTrend} />
          )}
        </Card>

        <Card
          flush
          title="Resolution history"
          subtitle={`${sorted.length.toLocaleString()} cases closed in this period`}
          actions={
            <div style={{ display: 'flex', gap: 'var(--sp-2)', alignItems: 'center' }}>
              <SearchInput
                value={filters.search}
                onChange={(search) => patch({ search })}
                placeholder="Search history"
              />
              <Select
                align="right"
                label="Sort"
                value={sortKey}
                options={(
                  [
                    SortKey.RESOLVED_RECENT,
                    SortKey.AMOUNT_DESC,
                    SortKey.OLDEST,
                    SortKey.CASE_TYPE,
                    SortKey.NAME,
                  ] as const
                ).map((value) => ({ value, label: SORT_LABELS[value] }))}
                onChange={setSortKey}
              />
            </div>
          }
        >
          {isLoading ? (
            <TableSkeleton rows={8} columns={9} />
          ) : sorted.length === 0 ? (
            <EmptyState
              icon={<IconClock size={24} />}
              title="No cases resolved in this period"
              body="Resolved cases appear here with their original exposure, resolution date, and the amount actually recovered."
            />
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
