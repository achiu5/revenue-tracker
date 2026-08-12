/**
 * Overview — the executive view.
 *
 * Reading order is deliberate and answers, in sequence:
 *   1. How much money is at risk right now?      (KPI row, primary card)
 *   2. Where is it coming from?                   (category split)
 *   3. Is it getting better or worse?             (balance over time)
 *   4. What needs action?                         (aging + priority queue)
 *   5. How much have we recovered?                (KPI row, last card)
 */

import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { DerivedCase } from '@/types/case';
import { CaseType } from '@/types/case';
import { useCases } from '@/hooks/useCases';
import { useFilters } from '@/hooks/useFilters';
import {
  RangePreset,
  ResolutionScope,
  applyFilters,
  resolvePreset,
  RANGE_PRESET_LABELS,
} from '@/selectors/filters';
import { computeOverviewKpis, totalOpenAllTime } from '@/selectors/kpis';
import {
  agingBreakdown,
  categoryBreakdown,
  priorityQueue,
  workStateBreakdown,
} from '@/selectors/breakdowns';
import { autoGranularity, buildSparkline, buildTimeSeries } from '@/selectors/timeseries';
import { formatCurrency, formatCurrencyWhole } from '@/utils/money';
import { PageHeader } from '@/components/layout/AppLayout';
import { Card } from '@/components/ui/Card';
import { KpiCard } from '@/components/ui/KpiCard';
import { DateRangePicker } from '@/components/ui/DateRangePicker';
import {
  ChartSkeleton,
  EmptyState,
  ErrorState,
  KpiSkeleton,
  TableSkeleton,
} from '@/components/ui/States';
import { RevenueLossChart } from '@/components/charts/RevenueLossChart';
import { CategoryChart } from '@/components/charts/CategoryChart';
import { AgingChart } from '@/components/charts/AgingChart';
import { CaseTable } from '@/components/case/CaseTable';
import { CaseDrawer } from '@/components/case/CaseDrawer';
import { IconCheck } from '@/components/ui/Icons';

type SeriesView = 'all' | CaseType;

export function OverviewPage() {
  const { cases, state, error, refresh } = useCases();
  const { filters, setRange } = useFilters(RangePreset.LAST_30);
  const [seriesView, setSeriesView] = useState<SeriesView>('all');
  const [selected, setSelected] = useState<DerivedCase | null>(null);
  const navigate = useNavigate();

  const scoped = useMemo(() => applyFilters(cases, filters), [cases, filters]);

  /**
   * The same filters minus the date range. Recovered-revenue and
   * prior-period figures read from this so a case reported before the window
   * but collected inside it is still counted as this period's recovery.
   */
  const undated = useMemo(
    () =>
      applyFilters(cases, {
        ...filters,
        range: resolvePreset(RangePreset.ALL_TIME),
      }),
    [cases, filters],
  );

  const kpis = useMemo(
    () => computeOverviewKpis(scoped, undated, filters.range),
    [scoped, undated, filters.range],
  );

  const allTime = useMemo(() => totalOpenAllTime(cases), [cases]);

  const series = useMemo(
    () =>
      buildTimeSeries(
        scoped,
        filters.range,
        autoGranularity(filters.range),
        seriesView === 'all' ? undefined : seriesView,
      ),
    [scoped, filters.range, seriesView],
  );

  const categories = useMemo(() => categoryBreakdown(scoped), [scoped]);
  const aging = useMemo(() => agingBreakdown(scoped), [scoped]);
  const workStates = useMemo(() => workStateBreakdown(scoped), [scoped]);
  const queue = useMemo(() => priorityQueue(scoped, 8), [scoped]);

  const sparks = useMemo(
    () => ({
      total: buildSparkline(scoped, filters.range, 'atRisk'),
      recovered: buildSparkline(scoped, filters.range, 'recovered'),
    }),
    [scoped, filters.range],
  );

  const periodLabel = RANGE_PRESET_LABELS[filters.range.preset].toLowerCase();
  const isLoading = state === 'loading';

  // Open cases sitting outside the selected window still hold real money. If
  // the window hides any, say so on the primary card rather than letting the
  // headline read falsely low.
  const hiddenOpenValue = allTime.value - kpis.currentPotentialLoss;
  const hasHiddenOpen = hiddenOpenValue > 0.01;

  if (state === 'error' && error) {
    return (
      <>
        <PageHeader title="Overview" />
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
        title="Overview"
        subtitle={`Valet revenue leakage · ${RANGE_PRESET_LABELS[filters.range.preset]}`}
        actions={<DateRangePicker range={filters.range} onChange={setRange} />}
      />

      <div className="page">
        {/* ---- 1. How much is at risk? ---- */}
        <div className="kpi-grid">
          {isLoading ? (
            <KpiSkeleton count={5} />
          ) : (
            <>
              <KpiCard
                primary
                label="Current potential revenue loss"
                value={formatCurrencyWhole(kpis.currentPotentialLoss)}
                delta={kpis.currentPotentialLossDelta}
                deltaSuffix="vs. prior period"
                meta={
                  hasHiddenOpen
                    ? `${formatCurrencyWhole(allTime.value)} open all time`
                    : `${kpis.openCases} open cases`
                }
                spark={sparks.total}
                sparkColor="var(--accent)"
                drillTo="/cases?scope=UNRESOLVED"
              />

              <KpiCard
                label="Missed parking at risk"
                value={formatCurrencyWhole(kpis.missedParkingAtRisk)}
                swatch="var(--series-missed)"
                delta={kpis.missedParkingDelta}
                meta={`${kpis.missedParkingCases} cases`}
                drillTo="/cases?scope=UNRESOLVED&type=MISSED_PARKING"
              />

              <KpiCard
                label="Hot ticket at risk"
                value={formatCurrencyWhole(kpis.hotTicketAtRisk)}
                swatch="var(--series-hot)"
                delta={kpis.hotTicketDelta}
                meta={`${kpis.hotTicketCases} cases`}
                drillTo="/cases?scope=UNRESOLVED&type=HOT_TICKET"
              />

              <KpiCard
                label="Open cases"
                value={String(kpis.openCases)}
                delta={kpis.openCasesDelta}
                deltaFormat="number"
                meta={
                  kpis.averageCaseAge != null
                    ? `${kpis.averageCaseAge.toFixed(1)}d average age`
                    : undefined
                }
                drillTo="/cases?scope=UNRESOLVED"
              />

              <KpiCard
                label="Revenue recovered"
                value={formatCurrencyWhole(kpis.revenueRecovered)}
                swatch="var(--series-recovered)"
                delta={kpis.revenueRecoveredDelta}
                meta={`${kpis.recoveredCases} cases closed`}
                spark={sparks.recovered}
                sparkColor="var(--series-recovered)"
                drillTo="/completed"
              />
            </>
          )}
        </div>

        {/* ---- 2 & 3. Why, and which direction? ---- */}
        <div className="grid-2-1">
          <Card
            title="Revenue loss over time"
            subtitle="New exposure against recoveries, and the balance still outstanding"
            actions={
              <div className="segmented" role="group" aria-label="Filter chart by case type">
                {(
                  [
                    ['all', 'All', undefined],
                    [CaseType.MISSED_PARKING, 'Missed parking', 'var(--series-missed)'],
                    [CaseType.HOT_TICKET, 'Hot tickets', 'var(--series-hot)'],
                  ] as const
                ).map(([value, label, color]) => (
                  <button
                    key={value}
                    type="button"
                    className="segmented__item"
                    aria-pressed={seriesView === value}
                    onClick={() => setSeriesView(value as SeriesView)}
                  >
                    {color && (
                      <span className="segmented__swatch" style={{ background: color }} />
                    )}
                    {label}
                  </button>
                ))}
              </div>
            }
            footer={
              <span>
                Net change this period{' '}
                <strong
                  className="tabular"
                  style={{
                    color:
                      kpis.netChange > 0
                        ? 'var(--status-critical-text)'
                        : 'var(--status-good-text)',
                  }}
                >
                  {kpis.netChange > 0 ? '+' : ''}
                  {formatCurrency(kpis.netChange)}
                </strong>
                {' · '}
                {formatCurrency(kpis.newAtRisk)} added across {kpis.newCases} cases,{' '}
                {formatCurrency(kpis.clearedAtRisk)} cleared
              </span>
            }
          >
            {isLoading ? <ChartSkeleton height={260} /> : <RevenueLossChart data={series} />}
          </Card>

          <div style={{ display: 'grid', gap: 'var(--sp-5)' }}>
          <Card
            title="Where it comes from"
            subtitle="Open exposure by case type"
            footer={
              <span>
                {kpis.unmatchedCases > 0 ? (
                  <>
                    <strong>{kpis.unmatchedCases}</strong> open cases have no folio match —{' '}
                    <strong>{formatCurrency(kpis.unmatchedValue)}</strong> that cannot be
                    charged yet
                  </>
                ) : (
                  'Every open case is matched to a folio'
                )}
              </span>
            }
          >
            {isLoading ? (
              <ChartSkeleton height={180} />
            ) : (
              <CategoryChart rows={categories} drillBase="/cases" />
            )}
          </Card>

          <Card title="What the backlog is waiting on">
            {isLoading ? (
              <ChartSkeleton height={100} />
            ) : (
              <div className="statstrip">
                {workStates.map((row) => (
                  <div className="statstrip__item" key={row.state}>
                    <p className="statstrip__label">{row.label}</p>
                    <p className="statstrip__value">{formatCurrencyWhole(row.amount)}</p>
                    <p className="statstrip__sub">
                      {row.cases} {row.cases === 1 ? 'case' : 'cases'}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </Card>
          </div>
        </div>

        {/* ---- 4. What needs action? ---- */}
        <div className="grid-2-1">
          <Card
            title="Priority cases"
            subtitle="Ranked by age, guest status, folio match, and amount"
            flush
            actions={
              <button
                type="button"
                className="btn btn--sm"
                onClick={() => navigate('/cases?scope=UNRESOLVED')}
              >
                View all
              </button>
            }
          >
            {isLoading ? (
              <TableSkeleton rows={6} columns={7} />
            ) : queue.length === 0 ? (
              <EmptyState
                icon={<IconCheck size={24} />}
                title="No open cases"
                body={`Nothing is outstanding for the ${periodLabel}. Every parking charge in this period has been posted or closed.`}
              />
            ) : (
              <CaseTable
                cases={queue}
                columns={['type', 'date', 'age', 'name', 'folio', 'work', 'amount']}
                onRowClick={setSelected}
                selectedId={selected?.caseId}
              />
            )}
          </Card>

          <Card
            title="Open case aging"
            subtitle="Revenue at risk by how long it has been sitting"
            footer={
              kpis.oldestCaseAge != null ? (
                <span>
                  Oldest open case: <strong>{kpis.oldestCaseAge} days</strong>
                  {kpis.medianCaseAge != null && (
                    <> · median {kpis.medianCaseAge.toFixed(1)} days</>
                  )}
                </span>
              ) : undefined
            }
          >
            {isLoading ? (
              <ChartSkeleton height={200} />
            ) : (
              <AgingChart rows={aging} drillBase="/cases" />
            )}
          </Card>
        </div>
      </div>

      <CaseDrawer case={selected} onClose={() => setSelected(null)} />
    </>
  );
}

/** Re-exported so the router file stays tidy. */
export const scopeAll = ResolutionScope.ALL;
