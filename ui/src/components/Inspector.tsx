// The inspector: 300 px on the right. Docked when the window has room for it (toggling is then instant and
// remembered); otherwise it slides over the content from the right, starts closed, and leaves the same way.
import { clsx } from "clsx";
import { useEffect, useLayoutEffect, type ReactNode } from "react";
import { useMinWidth } from "../lib/media";
import { MOD_INSPECTOR } from "../lib/keyboard";
import { inspectorVisible, ui, useUi } from "../store/ui";
import { IconButton } from "./IconButton";
import "./Inspector.css";

/** `dockAt`: the window width from which this pane docks its inspector (three-column panes need more). */
export function Inspector({ label, children, dockAt = 1000 }: { label: string; children: ReactNode; dockAt?: number }) {
  const docked = useMinWidth(dockAt);
  const overlay = !docked;
  const open = useUi(inspectorVisible);
  const keyboard = useUi((s) => s.lastInput === "keyboard");
  useLayoutEffect(() => {
    if (useUi.getState().inspectorOverlay !== overlay) useUi.setState({ inspectorOverlay: overlay, overlayOpen: false });
  }, [overlay]);
  useEffect(() => {
    if (!overlay || !open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) useUi.setState({ overlayOpen: false });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [overlay, open]);
  if (!overlay && !open) return null;
  return (
    <aside
      className={clsx("inspector", overlay && "inspector-overlay", overlay && !open && "inspector-closed")}
      aria-label={label}
      {...(overlay && !open ? { inert: true } : {})}
      {...(keyboard ? { "data-instant": "" } : {})}
    >
      {children}
    </aside>
  );
}

export function InspectorToggle() {
  const open = useUi(inspectorVisible);
  return <IconButton icon="inspector" label={open ? "Hide Inspector" : "Show Inspector"} shortcut={MOD_INSPECTOR} onClick={ui.toggleInspector} />;
}

export function InspectorSection({ title, children, actions }: { title?: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <section className="insp-section">
      {title && <h2 className="insp-heading">{title}</h2>}
      {children}
      {actions && <div className="insp-actions">{actions}</div>}
    </section>
  );
}

export function FactList({ facts }: { facts: [ReactNode, ReactNode][] }) {
  return (
    <dl className="facts">
      {facts.map(([label, value], i) => (
        <div key={i} className="fact">
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function InspectorEmpty({ children }: { children: ReactNode }) {
  return <div className="insp-empty">{children}</div>;
}
