import { NavLink } from 'react-router-dom';
import { useCases } from '@/hooks/useCases';
import { formatTimestamp } from '@/utils/date';
import {
  IconCheck,
  IconDatabase,
  IconOverview,
  IconQueue,
  IconTrend,
} from '@/components/ui/Icons';

interface NavEntry {
  to: string;
  label: string;
  icon: typeof IconOverview;
  /** Live count shown on the right. Only where the number drives behaviour. */
  count?: number;
}

export function Sidebar() {
  const { cases, state, fetchedAt, sourceLabel } = useCases();

  const openCount = cases.filter((c) => c.isUnresolved).length;
  const resolvedCount = cases.length - openCount;

  const entries: NavEntry[] = [
    { to: '/', label: 'Overview', icon: IconOverview },
    { to: '/cases', label: 'Active cases', icon: IconQueue, count: openCount },
    { to: '/completed', label: 'Completed', icon: IconCheck, count: resolvedCount },
    { to: '/trends', label: 'Trends', icon: IconTrend },
  ];

  const dotClass =
    state === 'error'
      ? 'source-chip__dot--error'
      : state === 'loading' || state === 'refreshing'
        ? 'source-chip__dot--stale'
        : '';

  return (
    <nav className="sidebar" aria-label="Main">
      <div className="sidebar__brand">
        <span className="sidebar__mark" aria-hidden="true">
          VR
        </span>
        <span className="sidebar__names">
          <span className="sidebar__product">Valet Revenue</span>
          <span className="sidebar__property">Front Office Operations</span>
        </span>
      </div>

      <div className="sidebar__nav">
        {entries.map((entry) => (
          <NavLink
            key={entry.to}
            to={entry.to}
            end={entry.to === '/'}
            className={({ isActive }) => `nav-item ${isActive ? 'is-active' : ''}`}
          >
            <span className="nav-item__icon">
              <entry.icon size={15} />
            </span>
            {entry.label}
            {entry.count != null && state === 'ready' && (
              <span className="nav-item__count">{entry.count}</span>
            )}
          </NavLink>
        ))}
      </div>

      <div className="sidebar__footer">
        <div className="source-chip" title={sourceLabel}>
          <span className={`source-chip__dot ${dotClass}`} />
          <span style={{ display: 'grid', minWidth: 0, gap: 1 }}>
            <span className="truncate" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <IconDatabase size={11} />
              {sourceLabel}
            </span>
            <span className="truncate">
              {state === 'loading'
                ? 'Loading…'
                : state === 'error'
                  ? 'Connection failed'
                  : `Synced ${formatTimestamp(fetchedAt)}`}
            </span>
          </span>
        </div>
      </div>
    </nav>
  );
}
