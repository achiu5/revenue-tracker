/**
 * Revenue loss over time.
 *
 * Two stacked panels over a shared x-axis rather than one chart:
 *
 *   top    — missed revenue (a STOCK: dollars never collected, running total)
 *   bottom — daily flows (a FLOW: dollars newly missed and recovered each day)
 *
 * These are both dollars but they are not the same quantity, and they differ by
 * an order of magnitude — the running total sits in the thousands while a day's
 * activity is $60. Plotting them together squashes the flows into the baseline;
 * giving them a second y-axis would let the two encodings be scaled
 * independently, which is exactly how a chart like this misleads. Two panels
 * keep each measure readable at its own scale while the shared x-axis preserves
 * the alignment that makes cause and effect visible.
 *
 * The flow panel draws newly missed revenue upward and recoveries downward, so
 * it reads as a ledger and the panel above reads as the running total.
 *
 * Note what does NOT appear as a downward bar: a case written off because the
 * car is gone. That closes the case but collects nothing, so it never reduces
 * missed revenue. Only money actually charged to a folio — or an amount that
 * proves never to have been owed — brings the line down.
 */

import { useMemo } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { TimePoint } from '@/selectors/timeseries';
import { formatCurrency, formatCurrencyCompact } from '@/utils/money';
import { formatFullDate } from '@/utils/date';
import { ChartLegend, ChartTooltip } from './ChartTooltip';
import { BAR_RADIUS, LINE_WIDTH, NO_ANIM, axisProps, gridProps } from './chartTheme';

interface RevenueLossChartProps {
  data: TimePoint[];
  /** Total height across both panels. */
  height?: number;
  /** Hide the flow panel and show the balance alone. */
  balanceOnly?: boolean;
}

interface ChartRow extends TimePoint {
  /** Negative so recoveries render below the flow panel's zero line. */
  recoveredNegative: number;
  /** Everything that reduces missed revenue in this bucket. */
  reducedTotal: number;
}

/** One tooltip serves both panels, so hovering either shows the full picture. */
function renderTooltip(props: {
  active?: boolean;
  payload?: Array<{ payload?: unknown }>;
}) {
  const { active, payload } = props;
  if (!active || !payload?.length) return null;
  const point = payload[0].payload as ChartRow | undefined;
  if (!point) return null;

  return (
    <ChartTooltip
      title={formatFullDate(point.date)}
      rows={[
        {
          label: 'Missed revenue',
          value: formatCurrency(point.missedRevenue),
          color: 'var(--series-missed)',
        },
        {
          label: 'Newly missed',
          value: formatCurrency(point.newAtRisk),
          color: 'var(--series-hot)',
        },
        {
          label: 'Recovered',
          value: formatCurrency(point.recovered),
          color: 'var(--series-recovered)',
        },
        ...(point.notOwed > 0
          ? [
              {
                label: 'Never owed',
                value: formatCurrency(point.notOwed),
                color: 'var(--ink-muted)',
              },
            ]
          : []),
        ...(point.writtenOff > 0
          ? [
              {
                label: 'Written off (stays missed)',
                value: formatCurrency(point.writtenOff),
                color: 'var(--ink-muted)',
              },
            ]
          : []),
      ]}
      note={`${point.newCases} new · ${point.resolvedCases} closed · still collectible ${formatCurrency(
        point.stillCollectible,
      )}`}
    />
  );
}

export function RevenueLossChart({
  data,
  height = 340,
  balanceOnly = false,
}: RevenueLossChartProps) {
  const rows = useMemo<ChartRow[]>(
    () =>
      data.map((p) => ({
        ...p,
        reducedTotal: p.recovered + p.notOwed,
        recoveredNegative: -(p.recovered + p.notOwed),
      })),
    [data],
  );

  // Thin x-axis labels so ticks never collide at narrow widths.
  const tickInterval = Math.max(0, Math.floor(rows.length / 8) - 1);

  /**
   * Explicit, symmetric domain for the flow panel.
   *
   * Left to itself Recharts widens this axis to cover the balance series that
   * shares the data array, which would scale a $250 day against a $2,000
   * ceiling and squash every bar to a sliver — the exact problem splitting the
   * panels was meant to solve. Symmetric bounds also keep the zero line
   * centred so additions and clearances stay visually comparable.
   */
  const flowDomain = useMemo<[number, number]>(() => {
    const peak = Math.max(
      ...rows.map((r) => Math.max(r.newAtRisk, r.reducedTotal)),
      1,
    );
    const padded = peak * 1.05;
    return [-padded, padded];
  }, [rows]);

  // Both panels reserve the same axis width so their plot areas line up
  // exactly — misaligned panels would break the shared-x reading. Recharts'
  // syncId is deliberately NOT used to link them: it also synchronises the y
  // domain, which drags the flow panel's scale up to the balance panel's
  // ceiling and squashes every bar. Alignment comes from the matched axis
  // width instead.
  const AXIS_WIDTH = 54;

  // The flow panel gets a real share of the height; squeezed into a sliver
  // its bars stop being comparable, which is the only thing it is there for.
  const balanceHeight = balanceOnly ? height : Math.round(height * 0.56);
  const flowHeight = height - balanceHeight;

  return (
    <div>
      <ChartLegend
        items={[
          { label: 'Missed revenue', color: 'var(--series-missed)', shape: 'square' },
          { label: 'Newly missed', color: 'var(--series-hot)', shape: 'square' },
          { label: 'Recovered', color: 'var(--series-recovered)', shape: 'square' },
        ]}
      />

      {/* --- Panel 1: the running total of revenue never collected --- */}
      <div style={{ height: balanceHeight, marginTop: 'var(--sp-4)' }}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <defs>
              <linearGradient id="balanceFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--series-missed)" stopOpacity={0.18} />
                <stop offset="100%" stopColor="var(--series-missed)" stopOpacity={0.01} />
              </linearGradient>
            </defs>

            <CartesianGrid {...gridProps} />
            {/* Ticks live on the flow panel below; this panel shares its x. */}
            <XAxis dataKey="label" {...axisProps} tick={false} height={0} />
            <YAxis
              {...axisProps}
              width={AXIS_WIDTH}
              tickFormatter={(v: number) => formatCurrencyCompact(v)}
            />
            <Tooltip
              cursor={{ stroke: 'var(--border-strong)', strokeWidth: 1 }}
              content={renderTooltip}
            />
            <Area
              {...NO_ANIM}
              type="monotone"
              dataKey="missedRevenue"
              stroke="var(--series-missed)"
              strokeWidth={LINE_WIDTH}
              fill="url(#balanceFill)"
              dot={false}
              activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--surface)' }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      {/* --- Panel 2: what moved it ---
          The two panels carry different scales, so they get an explicit rule
          and label between them. Without the break the flow axis's ticks read
          as a continuation of the running-total axis above, and "$400, $818"
          looks like one broken scale. */}
      {!balanceOnly && (
        <div
          style={{
            borderTop: '1px solid var(--border)',
            marginTop: 'var(--sp-3)',
            paddingTop: 'var(--sp-1)',
          }}
        >
          <p
            className="eyebrow"
            style={{ paddingLeft: 2, marginBottom: 'var(--sp-1)' }}
          >
            Daily change
          </p>
        </div>
      )}
      {!balanceOnly && (
        <div style={{ height: flowHeight }}>
          <ResponsiveContainer width="100%" height="100%">
            {/* No stacking: additions and recoveries sit on opposite sides of
                zero, so they never overlap and a stack adds nothing but a
                geometry pass that Recharts gets wrong for signed values. */}
            <BarChart
              data={rows}
              margin={{ top: 4, right: 8, bottom: 0, left: 0 }}
              barGap={1}
            >
              <CartesianGrid {...gridProps} />
              <XAxis
                dataKey="label"
                {...axisProps}
                interval={tickInterval}
                minTickGap={16}
                dy={4}
              />
              <YAxis
                {...axisProps}
                width={AXIS_WIDTH}
                domain={flowDomain}
                tickFormatter={(v: number) => formatCurrencyCompact(Math.abs(v))}
                tickCount={3}
              />
              {/* The zero line is this panel's spine — it earns a visible stroke. */}
              <ReferenceLine y={0} stroke="var(--axis)" strokeWidth={1} />
              <Tooltip cursor={{ fill: 'var(--surface-hover)' }} content={renderTooltip} />

              <Bar
              {...NO_ANIM}
                dataKey="newAtRisk"
                fill="var(--series-hot)"
                radius={BAR_RADIUS}
                maxBarSize={10}
              />
              <Bar
              {...NO_ANIM}
                dataKey="recoveredNegative"
                fill="var(--series-recovered)"
                radius={[0, 0, 3, 3]}
                maxBarSize={10}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
