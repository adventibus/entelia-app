// The sidebar: engine status on top, then two labelled groups. In narrow windows it slides over the content
// and closes after a choice.
import { clsx } from "clsx";
import { useData, workspaceBrowsing } from "../store/data";
import { ui, useUi } from "../store/ui";
import { formatRoute, useRoute, type Pane } from "../lib/route";
import { useSizeClass } from "../lib/media";
import { needsItems } from "../lib/needs";
import { Icon, type IconName } from "../components/Icon";
import { EngineHeader } from "./EngineHeader";
import "./Sidebar.css";

const GROUPS: { title: string; items: { pane: Pane; label: string; icon: IconName }[] }[] = [
  {
    title: "Activity",
    items: [
      { pane: "runs", label: "Runs", icon: "runs" },
      { pane: "needs", label: "Needs You", icon: "needs" },
    ],
  },
  {
    title: "Engine",
    items: [
      { pane: "agents", label: "Agents", icon: "agents" },
      { pane: "effects", label: "Effects", icon: "effects" },
      { pane: "workers", label: "Workers", icon: "workers" },
      { pane: "workspaces", label: "Workspaces", icon: "workspaces" },
      { pane: "settings", label: "Settings", icon: "settings" },
    ],
  },
];

export function Sidebar() {
  const route = useRoute();
  const open = useUi((s) => s.sidebarOpen);
  const keyboard = useUi((s) => s.lastInput === "keyboard");
  const size = useSizeClass();
  const needs = useData((s) => needsItems(s.tasks, s.unknown, s.attention).length);
  const browsing = useData(workspaceBrowsing);
  const overlay = size === "narrow";
  if (!overlay && !open) return null;
  const close = () => overlay && ui.toggleSidebar();
  return (
    <>
      {overlay && <div className={clsx("sidebar-scrim", !open && "sidebar-scrim-hidden")} onClick={close} aria-hidden="true" />}
      <nav
        className={clsx("sidebar", overlay && "sidebar-overlay", overlay && !open && "sidebar-closed")}
        aria-label="Sidebar"
        {...(overlay && !open ? { inert: true } : {})}
        {...(keyboard ? { "data-instant": "" } : {})}
      >
        <EngineHeader />
        {GROUPS.map((group) => (
          <div key={group.title} className="sidebar-group" role="group" aria-labelledby={`sidebar-${group.title}`}>
            <h2 id={`sidebar-${group.title}`} className="sidebar-heading">
              {group.title}
            </h2>
            {group.items.filter((item) => item.pane !== "workspaces" || browsing).map((item) => (
              <a
                key={item.pane}
                href={formatRoute({ pane: item.pane })}
                className="sidebar-item"
                aria-current={route.pane === item.pane ? "page" : undefined}
                onClick={close}
              >
                <Icon name={item.icon} />
                <span className="ellipsis">{item.label}</span>
                {item.pane === "needs" && needs > 0 && <span className="sidebar-count num">{needs}</span>}
              </a>
            ))}
          </div>
        ))}
      </nav>
    </>
  );
}
