import type { ReactNode } from 'react';
import { Outlet } from 'react-router-dom';
import { useCases } from '@/hooks/useCases';
import { useTheme } from '@/hooks/useTheme';
import { IconMoon, IconRefresh, IconSun } from '@/components/ui/Icons';
import { Sidebar } from './Sidebar';
import './layout.css';

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}

/**
 * Page header, rendered by each page into the sticky topbar slot.
 *
 * Kept as a plain component rather than context: pages are few, and the
 * indirection would cost more than it saves.
 */
export function PageHeader({ title, subtitle, actions }: PageHeaderProps) {
  const { refresh, state } = useCases();
  const { theme, toggle } = useTheme();
  const isBusy = state === 'loading' || state === 'refreshing';

  return (
    <header className="topbar">
      <div className="topbar__titles">
        <h1 className="topbar__title">{title}</h1>
        {subtitle && <p className="topbar__subtitle">{subtitle}</p>}
      </div>

      <div className="topbar__actions">
        {actions}

        <button
          type="button"
          className="btn btn--ghost btn--icon"
          onClick={() => void refresh()}
          disabled={isBusy}
          aria-label="Refresh data"
          title="Refresh data"
        >
          <IconRefresh
            size={15}
            style={
              isBusy
                ? { animation: 'spin 900ms linear infinite', transformOrigin: 'center' }
                : undefined
            }
          />
        </button>

        <button
          type="button"
          className="btn btn--ghost btn--icon"
          onClick={toggle}
          aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
          title={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
        >
          {theme === 'light' ? <IconMoon size={15} /> : <IconSun size={15} />}
        </button>
      </div>
    </header>
  );
}

export function AppLayout() {
  return (
    <div className="shell">
      <Sidebar />
      <div className="main">
        <Outlet />
      </div>
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}
