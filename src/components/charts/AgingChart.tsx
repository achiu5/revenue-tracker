/**
 * Open case aging.
 *
 * Buckets are ordinal magnitude, not identity, so this uses a single-hue
 * sequential ramp stepping light-to-dark with age. Older reads as heavier
 * without painting the interface red — an alarmist chart gets ignored, and
 * every bucket here is a normal part of the workflow.
 *
 * Bars are clickable and drill through to the filtered work queue.
 */

import { useNavigate } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { AgingRow } from '@/selectors/breakdowns';
import { formatCurrency, formatCurrencyCompact } from '@/utils/money';
import { ChartTooltip } from './ChartTooltip';
import {
  BAR_RADIUS,
  CHART_MARGIN,
  NO_ANIM,
  agingColor,
  axisProps,
  gridProps,
} from './chartTheme';

interface AgingChartProps {
  rows: AgingRow[];
  height?: number;
  drillBase?: string;
}

export function AgingChart({ rows, height = 220, drillBase }: AgingChartProps) {
  const navigate = useNavigate();
  const total = rows.reduce((t, r) => t + r.cases, 0);

  if (total === 0) {
    return (
      <p style={{ fontSize: 'var(--text-sm)', color: 'var(--ink-muted)' }}>
        No open cases to age.
      </p>
    );
  }

  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ ...CHART_MARGIN, top: 20 }}>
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
              const row = payload[0].payload as AgingRow;
              return (
                <ChartTooltip
                  title={`Open ${row.label}`}
                  rows={[
                    { label: 'Revenue at risk', value: formatCurrency(row.amount) },
                    { label: 'Cases', value: String(row.cases) },
                    {
                      label: 'Missed parking',
                      value: String(row.missedParkingCases),
                      color: 'var(--series-missed)',
                    },
                    {
                      label: 'Hot tickets',
                      value: String(row.hotTicketCases),
                      color: 'var(--series-hot)',
                    },
                  ]}
                  note={drillBase ? 'Click to open these cases' : undefined}
                />
              );
            }}
          />

          <Bar
              {...NO_ANIM}
            dataKey="amount"
            radius={BAR_RADIUS}
            maxBarSize={64}
            cursor={drillBase ? 'pointer' : undefined}
            onClick={(data: unknown) => {
              if (!drillBase) return;
              const row = data as AgingRow;
              navigate(
                `${drillBase}?scope=UNRESOLVED&age=${encodeURIComponent(row.bucket)}`,
              );
            }}
          >
            {rows.map((row) => (
              <Cell key={row.bucket} fill={agingColor(row.severityIndex)} />
            ))}
            {/* Direct labels: case counts sit on the bars so the second measure
                is readable without a tooltip, and so meaning never depends on
                the ramp step alone. */}
            <LabelList
              dataKey="cases"
              position="top"
              offset={6}
              formatter={(v: number) => (v > 0 ? `${v}` : '')}
              style={{
                fill: 'var(--ink-secondary)',
                fontSize: 11,
                fontWeight: 600,
              }}
            />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
