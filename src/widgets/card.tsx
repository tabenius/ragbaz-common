import React from 'react';

/**
 * A surface panel for dashboards and summaries. Presentation only: it renders
 * whatever the host passes and reaches for no data of its own. Pair with
 * {@link CardGrid} for a responsive board. The optional `action` sits opposite
 * the title (an "Open →" link, a refresh button); `tone="attention"` adds a
 * danger-toned leading edge for a card that needs the reader.
 */
export function Card({ title, icon, action, tone = 'default', className = '', children }: {
  title?: React.ReactNode;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  tone?: 'default' | 'attention';
  className?: string;
  children?: React.ReactNode;
}) {
  const id = React.useId();
  const titleId = title != null ? `${id}-title` : undefined;
  return (
    <section
      className={`ragbaz-card${tone === 'attention' ? ' ragbaz-card--attention' : ''}${className ? ` ${className}` : ''}`}
      aria-labelledby={titleId}
    >
      {(title != null || action != null) && (
        <div className="ragbaz-card__head">
          <div className="ragbaz-card__title">
            {icon != null && <span className="ragbaz-card__icon" aria-hidden="true">{icon}</span>}
            {title != null && <h3 id={titleId} className="ragbaz-card__heading">{title}</h3>}
          </div>
          {action != null && <div className="ragbaz-card__action">{action}</div>}
        </div>
      )}
      <div className="ragbaz-card__body">{children}</div>
    </section>
  );
}

/**
 * A responsive grid of {@link Card}s. Columns fit automatically down to `min`
 * (default `16rem`); give a child the `ragbaz-card--wide` class to let it span
 * two columns. Presentation only.
 */
export function CardGrid({ children, min = '16rem', className = '' }: {
  children?: React.ReactNode;
  min?: string;
  className?: string;
}) {
  return (
    <div
      className={`ragbaz-card-grid${className ? ` ${className}` : ''}`}
      style={{ '--ragbaz-card-min': min } as React.CSSProperties}
    >
      {children}
    </div>
  );
}
