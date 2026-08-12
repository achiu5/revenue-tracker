/**
 * Charts for the Completed page.
 */

import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { TimePoint } from '@/selectors/timeseries';
import type { ResolutionTimeTrendPoint } from '@/selectors/trends';
import { formatCurrency, formatCurrencyCompact } from '@/utils/money';
import { formatFullDate } from '@/utils/date';
import { ChartLegend, ChartTooltip } from './ChartTooltip';
import {
  BAR_RADIUS,
  CHART_MARGIN,
  LINE_WIDTH,
  NO_ANIM,
  axisProps,
  gridProps,
} from './chartTheme';

/**
 * Recovered dollars per period.
 *
 * Uses BarChart rather than ComposedChart deliberately: in this Recharts build
 * a <Bar> nested in a ComposedChart renders an empty group, so any bars-only
 * chart must use BarChart. <Area> and <Line> are unaffected.
 */
export function RecoveredOverTimeChart({
  data,
  height = 240,
}: {
  data: TimePoint[];
  height?: number;
}) {
  const tickInterval = Math.max(0, Math.floor(data.length / 8) - 1);

  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={CHART_MARGIN}>
          <CartesianGrid {...gridProps} />
          <XAxis dataKey="label" {...axisProps} interval={tickInterval} dy={4} />
          <YAxis
            {...axisProps}
            width={54}
            tickFormatter={(v: number) => formatCurrencyCompact(v)}
          />
          <Tooltip
            cursor={{ fill: 'var(--surface-hover)' }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const point = payload[0].payload as TimePoint;
              return (
                <ChartTooltip
                  title={formatFullDate(point.date)}
                  rows={[
                    {
                      label: 'Recovered',
                      value: formatCurrency(point.recovered),
                      color: 'var(--series-recovered)',
                    },
                    ...(point.writtenOff > 0
                      ? [
                          {
                            label: 'Closed uncollected',
                            value: formatCurrency(point.writtenOff),
                            color: 'var(--ink-muted)',
                          },
                        ]
                      : []),
                  ]}
                  note={`${point.resolvedCases} cases closed`}
                />
              );
            }}
          />
          <Bar
              {...NO_ANIM}
            dataKey="recovered"
            fill="var(--series-recovered)"
            radius={BAR_RADIUS}
            maxBarSize={26}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/**
 * Median resolution time with an interquartile band.
 *
 * The band is the point: a mean alone hides the case that sat for three weeks,
 * and that case is the one worth investigating.
 */
export function ResolutionTimeChart({
  data,
  height = 220,
}: {
  data: ResolutionTimeTrendPoint[];
  height?: number;
}) {
  // Recharts needs the band as [low, high] pairs to render it as a range area.
  const rows = data.map((p) => ({
    ...p,
    band: p.p25 != null && p.p75 != null ? [p.p25, p.p75] : null,
  }));

  return (
    <div>
      <ChartLegend
        items={[
          { label: 'Median days', color: 'var(--series-missed)', shape: 'line' },
          { label: 'Middle 50% of cases', color: 'var(--series-missed-fill)', shape: 'square' },
        ]}
      />
      <div style={{ height, marginTop: 'var(--sp-4)' }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rows} margin={CHART_MARGIN}>
            <CartesianGrid {...gridProps} />
            <XAxis dataKey="label" {...axisProps} dy={4} />
            <YAxis
              {...axisProps}
              width={36}
              tickFormatter={(v: number) => `${v}d`}
              allowDecimals={false}
            />
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const point = payload[0].payload as ResolutionTimeTrendPoint;
                if (point.cases === 0) {
                  return (
                    <ChartTooltip
                      title={`Week of ${point.label}`}
                      rows={[{ label: 'Cases closed', value: '0' }]}
                    />
                  );
                }
                return (
                  <ChartTooltip
                    title={`Week of ${point.label}`}
                    rows={[
                      {
                        label: 'Median',
                        value: `${point.median?.toFixed(1) ?? '—'} days`,
                        color: 'var(--series-missed)',
                      },
                      {
                        label: 'Middle 50%',
                        value:
                          point.p25 != null && point.p75 != null
                            ? `${point.p25.toFixed(1)}–${point.p75.toFixed(1)} days`
                            : '—',
                      },
                    ]}
                    note={`${point.cases} cases closed`}
                  />
                );
              }}
            />
            <Area
              {...NO_ANIM}
              dataKey="band"
              stroke="none"
              fill="var(--series-missed-fill)"
              connectNulls
              isAnimationActive={false}
            />
            <Line
              {...NO_ANIM}
              type="monotone"
              dataKey="median"
              stroke="var(--series-missed)"
              strokeWidth={LINE_WIDTH}
              dot={{ r: 2.5, strokeWidth: 0, fill: 'var(--series-missed)' }}
              connectNulls
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
