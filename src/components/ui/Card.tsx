import type { ReactNode } from 'react';

interface CardProps {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  /** Removes body padding — for tables that should meet the card edges. */
  flush?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

export function Card({
  title,
  subtitle,
  actions,
  footer,
  children,
  flush = false,
  className = '',
  style,
}: CardProps) {
  return (
    <section className={`card ${className}`} style={style}>
      {(title || actions) && (
        <header className="card__header">
          <div className="card__titles">
            {title && <h2 className="card__title">{title}</h2>}
            {subtitle && <p className="card__subtitle">{subtitle}</p>}
          </div>
          {actions && <div className="card__actions">{actions}</div>}
        </header>
      )}
      <div className={`card__body ${flush ? 'card__body--flush' : ''}`}>{children}</div>
      {footer && <footer className="card__footer">{footer}</footer>}
    </section>
  );
}
