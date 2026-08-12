/** Empty, loading and error states. */

import type { ReactNode } from 'react';
import { IconAlert, IconInbox, IconRefresh } from './Icons';

interface EmptyStateProps {
  title: string;
  body?: string;
  icon?: ReactNode;
  action?: ReactNode;
}

export function EmptyState({ title, body, icon, action }: EmptyStateProps) {
  return (
    <div className="state">
      <div className="state__icon">{icon ?? <IconInbox size={24} />}</div>
      <p className="state__title">{title}</p>
      {body && <p className="state__body">{body}</p>}
      {action && <div className="state__actions">{action}</div>}
    </div>
  );
}

interface ErrorStateProps {
  title: string;
  detail?: string;
  onRetry?: () => void;
  retryable?: boolean;
}

export function ErrorState({ title, detail, onRetry, retryable = true }: ErrorStateProps) {
  return (
    <div className="state state--error" role="alert">
      <div className="state__icon">
        <IconAlert size={24} />
      </div>
      <p className="state__title">{title}</p>
      {detail && <p className="state__body">{detail}</p>}
      {retryable && onRetry && (
        <div className="state__actions">
          <button type="button" className="btn" onClick={onRetry}>
            <IconRefresh size={14} />
            Try again
          </button>
        </div>
      )}
    </div>
  );
}

/** A shimmering block, sized by the caller. */
export function Skeleton({
  width = '100%',
  height = 16,
  radius,
}: {
  width?: string | number;
  height?: string | number;
  radius?: number;
}) {
  return (
    <div
      className="skeleton"
      style={{ width, height, borderRadius: radius ?? 'var(--radius-sm)' }}
      aria-hidden="true"
    />
  );
}

/**
 * Loading placeholder for a KPI row.
 *
 * Mirrors the real card's geometry so the layout does not jump when data
 * arrives — a shifting KPI row is the most jarring loading state there is.
 */
export function KpiSkeleton({ count = 5 }: { count?: number }) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <div className="kpi" key={i} aria-hidden="true">
          <Skeleton width={96} height={12} />
          <div style={{ marginTop: 8 }}>
            <Skeleton width={124} height={28} />
          </div>
          <div style={{ marginTop: 8 }}>
            <Skeleton width={80} height={12} />
          </div>
        </div>
      ))}
    </>
  );
}

/** Loading placeholder for a chart card body. */
export function ChartSkeleton({ height = 240 }: { height?: number }) {
  return (
    <div
      style={{ height, display: 'flex', alignItems: 'flex-end', gap: 8 }}
      aria-hidden="true"
    >
      {[42, 68, 55, 80, 62, 90, 74, 58, 86, 70, 64, 92].map((h, i) => (
        <Skeleton key={i} width="100%" height={`${h}%`} />
      ))}
    </div>
  );
}

/** Loading placeholder for a table body. */
export function TableSkeleton({ rows = 6, columns = 6 }: { rows?: number; columns?: number }) {
  return (
    <div style={{ padding: 'var(--sp-3)' }} aria-hidden="true">
      {Array.from({ length: rows }, (_, r) => (
        <div
          key={r}
          style={{
            display: 'grid',
            gridTemplateColumns: `repeat(${columns}, 1fr)`,
            gap: 'var(--sp-4)',
            padding: 'var(--sp-3) 0',
          }}
        >
          {Array.from({ length: columns }, (_, c) => (
            <Skeleton key={c} height={12} width={c === 0 ? '60%' : '80%'} />
          ))}
        </div>
      ))}
    </div>
  );
}
