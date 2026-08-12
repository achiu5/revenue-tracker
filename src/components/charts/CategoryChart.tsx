/**
 * Revenue at risk by category.
 *
 * Two categories with two measures each (dollars and case count). A pie would
 * show one measure for two slices and force an angle comparison to do it; this
 * shows both measures, exact values, and stays clickable for drill-down.
 *
 * Built as hand-written bars rather than a chart library: at two rows, a
 * ResponsiveContainer plus axes is more machinery than the data deserves, and
 * this way the row is a real button with a real focus ring.
 */

import { useNavigate } from 'react-router-dom';
import type { CategoryRow } from '@/selectors/breakdowns';
import { CaseType } from '@/types/case';
import { formatCurrency, formatPercent } from '@/utils/money';
import './categoryChart.css';

interface CategoryChartProps {
  rows: CategoryRow[];
  /** Base path for drill-down; the case type is appended as a filter. */
  drillBase?: string;
}

const COLORS: Record<CaseType, string> = {
  MISSED_PARKING: 'var(--series-missed)',
  HOT_TICKET: 'var(--series-hot)',
};

export function CategoryChart({ rows, drillBase }: CategoryChartProps) {
  const navigate = useNavigate();
  const max = Math.max(...rows.map((r) => r.amount), 1);
  const totalCases = rows.reduce((t, r) => t + r.cases, 0);

  if (totalCases === 0) {
    return (
      <p style={{ fontSize: 'var(--text-sm)', color: 'var(--ink-muted)' }}>
        No open cases in this period.
      </p>
    );
  }

  return (
    <div className="catchart">
      {rows.map((row) => {
        const clickable = Boolean(drillBase);
        const Element = clickable ? 'button' : 'div';

        return (
          <Element
            key={row.key}
            type={clickable ? 'button' : undefined}
            className={`catchart__row ${clickable ? 'catchart__row--clickable' : ''}`}
            onClick={
              clickable
                ? () => navigate(`${drillBase}?scope=UNRESOLVED&type=${row.key}`)
                : undefined
            }
            aria-label={
              clickable
                ? `${row.label}: ${formatCurrency(row.amount)} across ${row.cases} cases. View cases.`
                : undefined
            }
          >
            <div className="catchart__head">
              <span className="catchart__label">
                <span
                  className="catchart__swatch"
                  style={{ background: COLORS[row.key] }}
                />
                {row.label}
              </span>
              <span className="catchart__amount tabular">
                {formatCurrency(row.amount)}
              </span>
            </div>

            <div className="catchart__track">
              <div
                className="catchart__bar"
                style={{
                  width: `${(row.amount / max) * 100}%`,
                  background: COLORS[row.key],
                }}
              />
            </div>

            <div className="catchart__meta">
              <span>
                {row.cases} {row.cases === 1 ? 'case' : 'cases'}
              </span>
              <span className="catchart__dot">·</span>
              <span>{formatCurrency(row.averageAmount)} avg</span>
              <span className="catchart__dot">·</span>
              <span>
                {row.averageAge != null ? `${row.averageAge.toFixed(1)}d avg age` : 'age n/a'}
              </span>
              <span className="catchart__share tabular">{formatPercent(row.share, 0)}</span>
            </div>
          </Element>
        );
      })}
    </div>
  );
}
