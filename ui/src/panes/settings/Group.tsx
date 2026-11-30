// System Settings layout: titled groups of rows, label on the left, value or control on the right.
import type { ReactNode } from "react";
import "./SettingsPane.css";

export function Group({ title, children, footer }: { title: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <section className="settings-group" aria-label={title}>
      <h2 className="settings-title">{title}</h2>
      <div className="settings-box">{children}</div>
      {footer && <div className="settings-footer">{footer}</div>}
    </section>
  );
}

export function Row({ label, children, htmlFor }: { label: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="settings-row">
      <label className="settings-label" htmlFor={htmlFor}>
        {label}
      </label>
      <div className="settings-value">{children}</div>
    </div>
  );
}
