import type { ReactNode } from 'react';

export function PageHeader({
  title,
  subtitle,
  actions,
  titleAction,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  /** A small control beside the title, such as a pencil to edit the page's record. */
  titleAction?: ReactNode;
}) {
  return (
    <header className="page-head">
      <div className="page-title">
        {titleAction ? (
          <div className="page-title-row">
            <h1>{title}</h1>
            {titleAction}
          </div>
        ) : (
          <h1>{title}</h1>
        )}
        {subtitle && <p className="muted">{subtitle}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  );
}
