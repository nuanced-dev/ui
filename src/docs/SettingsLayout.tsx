import { useId, type ReactNode } from "react";

export function SettingsPage({ title, description, children }: { title: ReactNode; description?: ReactNode; children: ReactNode }) {
  const titleId = useId();
  return (
    <div className="settings-content" role="region" aria-labelledby={titleId}>
      <header className="settings-page-header">
        <h2 id={titleId} className="settings-page-title">{title}</h2>
        {description && <p className="settings-page-description">{description}</p>}
      </header>
      {children}
    </div>
  );
}

export function SettingsSection({ title, description, footer, plain, children }: {
  title?: string;
  description?: ReactNode;
  footer?: ReactNode;
  plain?: boolean;
  children: ReactNode;
}) {
  const titleId = useId();
  return (
    <section className="settings-group" aria-labelledby={title ? titleId : undefined}>
      {(title || description) && (
        <div className="settings-group-header">
          {title && <h3 id={titleId} className="settings-group-title">{title}</h3>}
          {description && <p className="settings-group-description">{description}</p>}
        </div>
      )}
      {plain ? children : <div className="settings-group-body">{children}</div>}
      {footer && <div className="settings-group-footer">{footer}</div>}
    </section>
  );
}

export function SettingsRow({ label, description, tone, children }: {
  label: ReactNode;
  description?: ReactNode;
  tone?: "warn" | "error";
  children?: ReactNode;
}) {
  return (
    <div className="settings-row">
      <SettingsLabel label={label} description={description} tone={tone} />
      {children && <span className="settings-actions">{children}</span>}
    </div>
  );
}

export function SettingsLabel({ label, description, tone }: { label: ReactNode; description?: ReactNode; tone?: "warn" | "error" }) {
  return (
    <span className="settings-label">
      <span className="settings-label-text">{label}</span>
      {description && <small className={tone ? `is-${tone}` : undefined}>{description}</small>}
    </span>
  );
}
