/**
 * KPI card.
 *
 * Deliberately constrained: label, value, one delta, one line of secondary
 * context, and an optional sparkline. Cards that try to say five things say
 * none of them, so extra props are intentionally absent.
 */

import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Delta } from '@/selectors/kpis';
import { formatCurrencyDelta, formatPercentDelta } from '@/utils/money';
import { IconArrowDown, IconArrowUp, IconChevronRight, IconMinus } from './Icons';
import { Sparkline } from '../charts/Sparkline';

export type DeltaFormat = 'currency' | 'percent' | 'number' | 'points' | 'days';

interface DeltaPillProps {
  delta: Delta | null;
  /**
   * How to render the change. `points` is for deltas on a rate — a recovery
   * rate moving 66% -> 65% is "-1 pt", not "-1%", and conflating the two is a
   * standard way finance dashboards misreport.
   */
  format?: DeltaFormat;
  /** Appended after the number, e.g. "vs. prior 30 days". */
  suffix?: string;
}

export function DeltaPill({ delta, format = 'currency', suffix }: DeltaPillProps) {
  if (!delta) return null;

  const Arrow =
    delta.direction === 'flat'
      ? IconMinus
      : delta.absolute > 0
        ? IconArrowUp
        : IconArrowDown;

  const sign = delta.absolute > 0 ? '+' : '';

  let text: string;
  if (format === 'percent' && delta.percent != null) {
    text = formatPercentDelta(delta.percent, 0);
  } else if (format === 'points') {
    const rounded = Math.abs(delta.absolute) < 10 ? delta.absolute.toFixed(1) : String(Math.round(delta.absolute));
    text = `${sign}${rounded} pts`;
  } else if (format === 'days') {
    text = `${sign}${delta.absolute.toFixed(1)}d`;
  } else if (format === 'number') {
    text = `${sign}${Math.round(delta.absolute)}`;
  } else {
    text = formatCurrencyDelta(delta.absolute);
  }

  return (
    <span className={`delta delta--${delta.direction}`}>
      <span className="delta__arrow">
        <Arrow size={12} />
      </span>
      {text}
      {suffix && <span style={{ color: 'var(--ink-muted)', fontWeight: 400 }}> {suffix}</span>}
    </span>
  );
}

interface KpiCardProps {
  label: string;
  /** Pre-formatted. The card never formats money itself. */
  value: string;
  /** Secondary context under the value — one short phrase, not a paragraph. */
  meta?: ReactNode;
  delta?: Delta | null;
  deltaFormat?: DeltaFormat;
  deltaSuffix?: string;
  /** Series colour dot beside the label, for cards that map to a chart series. */
  swatch?: string;
  spark?: number[];
  sparkColor?: string;
  /** Emphasized treatment for the single most important number on the page. */
  primary?: boolean;
  /** Route (with query string) to drill into. Makes the whole card a link. */
  drillTo?: string;
}

export function KpiCard({
  label,
  value,
  meta,
  delta,
  deltaFormat = 'currency',
  deltaSuffix,
  swatch,
  spark,
  sparkColor,
  primary = false,
  drillTo,
}: KpiCardProps) {
  const navigate = useNavigate();
  const clickable = Boolean(drillTo);

  const content = (
    <>
      <div className="kpi__label">
        {swatch && <span className="kpi__swatch" style={{ background: swatch }} />}
        {label}
      </div>

      <div className="kpi__value tabular">{value}</div>

      <div className="kpi__row">
        <DeltaPill delta={delta ?? null} format={deltaFormat} suffix={deltaSuffix} />
        {meta && <span className="kpi__meta">{meta}</span>}
      </div>

      {spark && spark.length > 1 && (
        <div className="kpi__spark">
          <Sparkline values={spark} color={sparkColor ?? 'var(--accent)'} />
        </div>
      )}

      {clickable && (
        <span className="kpi__drill">
          <IconChevronRight size={14} />
        </span>
      )}
    </>
  );

  const className = `kpi ${primary ? 'kpi--primary' : ''} ${
    clickable ? 'kpi--clickable' : ''
  }`;

  if (clickable) {
    return (
      <button
        type="button"
        className={className}
        onClick={() => navigate(drillTo!)}
        aria-label={`${label}: ${value}. View the underlying cases.`}
      >
        {content}
      </button>
    );
  }

  return <div className={className}>{content}</div>;
}
