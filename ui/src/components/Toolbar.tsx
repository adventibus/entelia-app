// The 52 px toolbar every pane starts with: leading (sidebar toggle, back, title + subtitle), centre (a
// segmented control when the pane switches views), trailing (search, one prominent action, inspector toggle).
// Its hairline shows only while content scrolls under it.
import { clsx } from "clsx";
import type { ReactNode } from "react";
import { useUi, ui } from "../store/ui";
import { IconButton } from "./IconButton";
import { StatusText } from "./StatusText";
import { MOD_SIDEBAR } from "../lib/keyboard";
import "./Toolbar.css";

export interface ToolbarProps {
  title: ReactNode;
  subtitle?: ReactNode;
  center?: ReactNode;
  trailing?: ReactNode;
  /** Show the sidebar toggle (the pane's first toolbar). */
  sidebarToggle?: boolean;
  onBack?: () => void;
  scrolled?: boolean;
  /** Show the toolbar status text here (the pane's main toolbar). */
  status?: boolean;
  className?: string;
}

export function Toolbar({ title, subtitle, center, trailing, sidebarToggle, onBack, scrolled, status, className }: ToolbarProps) {
  const sidebarOpen = useUi((s) => s.sidebarOpen);
  return (
    <header className={clsx("toolbar", scrolled && "toolbar-scrolled", className)}>
      <div className="toolbar-lead">
        {sidebarToggle && (
          <IconButton icon="sidebar" label={sidebarOpen ? "Hide Sidebar" : "Show Sidebar"} shortcut={MOD_SIDEBAR} onClick={ui.toggleSidebar} />
        )}
        {onBack && <IconButton icon="back" label="Back" onClick={onBack} />}
        <div className="toolbar-title">
          <h1 className="ellipsis">{title}</h1>
          {subtitle && <div className="toolbar-subtitle">{subtitle}</div>}
        </div>
        {status && <StatusText />}
      </div>
      {center && <div className="toolbar-center">{center}</div>}
      <div className="toolbar-trail">{trailing}</div>
    </header>
  );
}
