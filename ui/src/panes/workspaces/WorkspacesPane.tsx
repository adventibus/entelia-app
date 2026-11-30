// Workspaces: the list beside the selected workspace's files and a preview. Shown only when the engine says
// it manages workspaces (`workspace_management`); management API v1 has no workspace routes otherwise.
import { useMemo, useState } from "react";
import type { Workspace } from "../../api/types";
import { useData, workspaceBrowsing } from "../../store/data";
import { navigate, useRoute } from "../../lib/route";
import { useSizeClass } from "../../lib/media";
import { plural, relative } from "../../lib/time";
import { Toolbar } from "../../components/Toolbar";
import { Table, type Column } from "../../components/Table";
import { EmptyState } from "../../components/EmptyState";
import { WorkspaceBrowser } from "./WorkspaceBrowser";
import { ui } from "../../store/ui";

const COLUMNS: Column<Workspace>[] = [
  {
    key: "id",
    title: "Workspace",
    render: (w) => (
      <span className="ws-row">
        <span className="ellipsis">{w.id}</span>
        <span className="secondary num">{relative(w.created)}</span>
      </span>
    ),
  },
];

export function WorkspacesPane() {
  const browsing = useData(workspaceBrowsing);
  if (!browsing) {
    return (
      <div className="pane">
        <div className="column">
          <Toolbar title="Workspaces" sidebarToggle status />
          <EmptyState title="Not Available">This engine does not offer workspace browsing.</EmptyState>
        </div>
      </div>
    );
  }
  return <WorkspaceList />;
}

function WorkspaceList() {
  const workspaces = useData((s) => s.workspaces);
  const route = useRoute();
  const size = useSizeClass();
  const [scrolled, setScrolled] = useState(false);
  const rows = useMemo(() => [...(workspaces ?? [])].sort((a, b) => b.created - a.created), [workspaces]);
  const current = rows.find((w) => w.id === route.id);
  const narrow = size === "narrow";
  return (
    <div className="pane">
      {(!narrow || !route.id) && (
        <div className="column column-list">
          <Toolbar title="Workspaces" subtitle={workspaces ? <span className="num">{plural(workspaces.length, "workspace")}</span> : undefined} sidebarToggle scrolled={scrolled} status />
          <Table
            label="Workspaces"
            rows={rows}
            rowId={(w) => w.id}
            columns={COLUMNS}
            selected={route.id ?? null}
            onSelect={(id) => {
              ui.select({ file: null });
              navigate(id ? { pane: "workspaces", id } : { pane: "workspaces" }, true);
            }}
            onScrolled={setScrolled}
            empty={<EmptyState title="No Workspaces" />}
          />
        </div>
      )}
      {(!narrow || route.id) && (
        <div className="column">
          <Toolbar
            title={current?.id ?? ""}
            subtitle={current ? `${current.owner} · ${current.provider} · keep: ${current.retention}` : undefined}
            {...(narrow ? { onBack: () => navigate({ pane: "workspaces" }) } : {})}
          />
          {current ? <WorkspaceBrowser workspace={current.id} /> : <EmptyState title="No Workspace Selected" />}
        </div>
      )}
    </div>
  );
}
