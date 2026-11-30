import type { ReactNode } from "react";
import "./EmptyState.css";

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty-state">
      <h2>{title}</h2>
      {children && <div className="empty-detail">{children}</div>}
    </div>
  );
}
