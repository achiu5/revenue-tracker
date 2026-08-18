/**
 * Trends / Analysis.
 *
 * Every view here answers a question the Overview cannot: whether the backlog
 * is structurally growing, where in the lifecycle cases stall, and whether the
 * team is closing faster than cases arrive.
 */

import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useCases } from '@/hooks/useCases';
import { useFilters } from '@/hooks/useFilters';
import {
  RangePreset,
  applyFilters,
  previousPeriod,
  resolvePreset,
} from '@/selectors/filters';
import { computeOverviewKpis } from '@/selectors/kpis';
import {
  ageDistribution,
  buildComparison,
  computePeriodStats,
  daysOfBacklog,
  recoveryRateTrend,
  throughputRatio,
} from '@/selectors/trends';
import { buildTimeSeries } from '@/selectors/timeseries';
import {
  formatCurrency,
  formatCurrencyCompact,
  formatCurrencyWhole,
  formatPercent,
  formatPercentDelta,
} from '@/utils/money';
import { PageHeader } from '@/components/layout/AppLayout';
import { Card } from '@/components/ui/Card';
import { DateRangePicker } from '@/components/ui/DateRangePicker';
import { ChartSkeleton, ErrorState } from '@/components/ui/States';
import { RevenueLossChart } from '@/components/charts/RevenueLossChart';
import { ChartTooltip } from '@/components/charts/ChartTooltip';
import {
  BAR_RADIUS,
  CHART_MARGIN,
  NO_ANIM,
  agingColor,
  axisProps,
  gridProps,
} from '@/components/charts/chartTheme';

type Granularity = 'week' | 'month';

export function TrendsPage() {
  const { cases, state, error, refresh } = useCases();
  const { filters, setRange } = useFilters(RangePreset.LAST_90);
  const [granularity, setGranularity] = useState<Granularity>('week');

  const scoped = useMemo(() => applyFilters(cases, filters), [cases, filters]);

  /** Non-date filters only — see computeOverviewKpis for why this is separate. */
  const undated = useMemo(
    () =>
      applyFilters(cases, { ...filters, range: resolvePreset(RangePreset.ALL_TIME) }),
    [cases, filters],
  );

  const series = useMemo(
    () => buildTimeSeries(scoped, filters.range, granularity),
    [scoped, filters.range, granularity],
  );

  const kpis = useMemo(
    () => computeOverviewKpis(scoped, undated, filters.range),
    [scoped, undated, filters.range],
  );

  const comparison = useMemo(() => {
    const prior = previousPeriod(filters.range);
    if (!prior) return null;
    return buildComparison(
      computePeriodStats(cases, filters.range, 'Current'),
      computePeriodStats(cases, prior, 'Previous'),
    );
  }, [cases, filters.range]);

  const ageBins = useMemo(() => ageDistribution(scoped), [scoped]);
  const recoveryTrend = useMemo(
    () => recoveryRateTrend(cases, filters.range),
    [cases, filters.range],
  );

  const throughput = useMemo(
    () => throughputRatio(cases, filters.range),
    [cases, filters.range],
  );
  const backlogDays = useMemo(
    () => daysOfBacklog(cases, filters.range),
    [cases, filters.range],
  );

  const isLoading = state === 'loading';

  if (state === 'error' && error) {
    return (
      <>
        <PageHeader title="Trends" />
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

  const formatValue = (
    value: number | null,
    format: 'currency' | 'number' | 'days' | 'percent',
  ): string => {
    if (value == null) return '—';
    if (format === 'currency') return formatCurrency(value);
    if (format === 'days') return `${value.toFixed(1)}d`;
    if (format === 'percent') return formatPercent(value);
    return Math.round(value).toLocaleString();
  };

  return (
    <>
      <PageHeader
        title="Trends"
        subtitle="Structural analysis of valet revenue leakage"
        actions={<DateRangePicker range={filters.range} onChange={setRange} />}
      />

      <div className="page">
        {/* Backlog health: three numbers that together say whether the process
            is keeping up, which no single chart states outright. */}
        <Card title="Backlog health">
          <div className="statstrip">
            <div className="statstrip__item">
              <p className="statstrip__label">Clearance ratio</p>
              <p className="statstrip__value">
                {throughput != null ? `${throughput.toFixed(2)}×` : '—'}
              </p>
              <p className="statstrip__sub">
                {throughput == null
                  ? 'No cases reported'
                  : throughput >= 1
                    ? 'Closing faster than cases arrive'
                    : 'Cases arriving faster than they close'}
              </p>
            </div>

            <div className="statstrip__item">
              <p className="statstrip__label">Backlog runway</p>
              <p className="statstrip__value">
                {backlogDays != null ? `${backlogDays.toFixed(1)}d` : '—'}
              </p>
              <p className="statstrip__sub">To clear the queue at the current rate</p>
            </div>

            <div className="statstrip__item">
              <p className="statstrip__label">Average case age</p>
              <p className="statstrip__value">
                {kpis.averageCaseAge != null ? `${kpis.averageCaseAge.toFixed(1)}d` : '—'}
              </p>
              <p className="statstrip__sub">
                Median{' '}
                {kpis.medianCaseAge != null ? `${kpis.medianCaseAge.toFixed(1)}d` : '—'} ·
                oldest {kpis.oldestCaseAge ?? '—'}d
              </p>
            </div>

            <div className="statstrip__item">
              <p className="statstrip__label">Avg. amount per case</p>
              <p className="statstrip__value">
                {kpis.averageAmountPerCase != null
                  ? formatCurrency(kpis.averageAmountPerCase)
                  : '—'}
              </p>
              <p className="statstrip__sub">Across {kpis.openCases} open cases</p>
            </div>

            <div className="statstrip__item">
              <p className="statstrip__label">Departed guests</p>
              <p className="statstrip__value">
                {formatCurrencyWhole(kpis.checkedOutOpenValue)}
              </p>
              <p className="statstrip__sub">
                {kpis.checkedOutOpenCases} open cases need a reverse folio
              </p>
            </div>
          </div>
        </Card>

        <Card
          title="Missed revenue"
          subtitle="Revenue never collected — rises with new leakage, falls only on recovery"
          actions={
            <div className="segmented" role="group" aria-label="Granularity">
              {(
                [
                  ['week', 'Weekly'],
                  ['month', 'Monthly'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className="segmented__item"
                  aria-pressed={granularity === value}
                  onClick={() => setGranularity(value)}
                >
                  {label}
                </button>
              ))}
            </div>
          }
        >
          {isLoading ? <ChartSkeleton height={280} /> : <RevenueLossChart data={series} height={340} />}
        </Card>

        <div className="grid-1-1">
          <Card
            title="Where open cases stall"
            subtitle="Distribution of open-case age, finer than the aging buckets"
            footer="Cases clustering past the first two bins point to a handoff that is not happening."
          >
            {isLoading ? (
              <ChartSkeleton height={220} />
            ) : (
              <div style={{ height: 220 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={ageBins} margin={CHART_MARGIN}>
                    <CartesianGrid {...gridProps} />
                    <XAxis dataKey="label" {...axisProps} dy={4} />
                    <YAxis {...axisProps} width={32} allowDecimals={false} />
                    <Tooltip
                      cursor={{ fill: 'var(--surface-hover)' }}
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const row = payload[0].payload as (typeof ageBins)[number];
                        return (
                          <ChartTooltip
                            title={`Open ${row.label} ${row.from === 0 ? 'day' : 'days'}`}
                            rows={[
                              { label: 'Cases', value: String(row.cases) },
                              { label: 'At risk', value: formatCurrency(row.amount) },
                            ]}
                          />
                        );
                      }}
                    />
                    <Bar dataKey="cases" radius={BAR_RADIUS} maxBarSize={40}>
                      {ageBins.map((row, i) => (
                        <Cell
                          key={row.label}
                          fill={agingColor(Math.floor((i / ageBins.length) * 5))}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>

          <Card
            title="Recovery rate by week"
            subtitle="Share of at-risk dollars actually collected on cases closed each week"
            footer="A falling rate with steady volume means cases are being closed without collecting."
          >
            {isLoading ? (
              <ChartSkeleton height={220} />
            ) : (
              <div style={{ height: 220 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={recoveryTrend} margin={CHART_MARGIN}>
                    <CartesianGrid {...gridProps} />
                    <XAxis dataKey="label" {...axisProps} dy={4} />
                    <YAxis
                      {...axisProps}
                      width={40}
                      domain={[0, 1]}
                      tickFormatter={(v: number) => `${Math.round(v * 100)}%`}
                    />
                    <Tooltip
                      cursor={{ fill: 'var(--surface-hover)' }}
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const row = payload[0].payload as (typeof recoveryTrend)[number];
                        return (
                          <ChartTooltip
                            title={`Week of ${row.label}`}
                            rows={[
                              {
                                label: 'Recovery rate',
                                value: formatPercent(row.rate),
                                color: 'var(--series-recovered)',
                              },
                              {
                                label: 'Recovered',
                                value: formatCurrency(row.recovered),
                              },
                              {
                                label: 'Eligible',
                                value: formatCurrency(row.eligible),
                              },
                            ]}
                          />
                        );
                      }}
                    />
                    <Bar
              {...NO_ANIM}
                      dataKey="rate"
                      fill="var(--series-recovered)"
                      radius={BAR_RADIUS}
                      maxBarSize={26}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>
        </div>

        {comparison && (
          <Card
            flush
            title="Period comparison"
            subtitle="Current period against the immediately preceding period of equal length"
          >
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Metric</th>
                    <th className="is-numeric">Current</th>
                    <th className="is-numeric">Previous</th>
                    <th className="is-numeric">Change</th>
                    <th className="is-numeric" style={{ width: '96px' }}>
                      %
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {comparison.map((row) => {
                    const isGood =
                      row.delta == null || row.delta === 0
                        ? null
                        : (row.delta > 0) === row.higherIsBetter;

                    return (
                      <tr key={row.metric}>
                        <td className="cell-primary">{row.metric}</td>
                        <td className="is-numeric">
                          {formatValue(row.current, row.format)}
                        </td>
                        <td className="is-numeric cell-muted">
                          {formatValue(row.previous, row.format)}
                        </td>
                        <td
                          className="is-numeric"
                          style={{
                            color:
                              isGood == null
                                ? 'var(--ink-muted)'
                                : isGood
                                  ? 'var(--status-good-text)'
                                  : 'var(--status-critical-text)',
                            fontWeight: 500,
                          }}
                        >
                          {row.delta == null
                            ? '—'
                            : `${row.delta > 0 ? '+' : ''}${formatValue(
                                row.delta,
                                row.format,
                              )}`}
                        </td>
                        <td
                          className="is-numeric"
                          style={{
                            color:
                              isGood == null
                                ? 'var(--ink-muted)'
                                : isGood
                                  ? 'var(--status-good-text)'
                                  : 'var(--status-critical-text)',
                          }}
                        >
                          {formatPercentDelta(row.percentDelta, 0)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        )}

        <Card
          title="New exposure by case type"
          subtitle="Which pathway is generating the leakage"
        >
          {isLoading ? (
            <ChartSkeleton height={220} />
          ) : (
            <div style={{ height: 220 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={series} margin={CHART_MARGIN}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="label" {...axisProps} dy={4} />
                  <YAxis
                    {...axisProps}
                    width={54}
                    tickFormatter={(v: number) => formatCurrencyCompact(v)}
                  />
                  <Tooltip
                    cursor={{ fill: 'var(--surface-hover)' }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const row = payload[0].payload as (typeof series)[number];
                      return (
                        <ChartTooltip
                          title={row.label}
                          rows={[
                            {
                              label: 'Newly missed',
                              value: formatCurrency(row.newAtRisk),
                              color: 'var(--series-hot)',
                            },
                          ]}
                          note={`${row.newCases} new cases`}
                        />
                      );
                    }}
                  />
                  <Bar
              {...NO_ANIM}
                    dataKey="newAtRisk"
                    fill="var(--series-hot)"
                    radius={BAR_RADIUS}
                    maxBarSize={30}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
