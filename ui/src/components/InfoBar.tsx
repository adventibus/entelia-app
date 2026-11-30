// A bar under the toolbar, only while something waits on the person. Plain text and one button.
import type { ReactNode } from "react";
import { Icon } from "./Icon";
import "./InfoBar.css";

export function InfoBar({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="info-bar" role="status">
      <Icon name="question" size={14} className="info-bar-icon" />
      <span className="info-bar-text">{children}</span>
      {action}
    </div>
  );
}
