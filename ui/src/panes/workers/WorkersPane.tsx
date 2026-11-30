// Workers: supervised processes and live sessions merged by name, with an inspector for the selected one.
// Add Worker… exists only where the app manages the process group (the desktop app).
import { useMemo, useState } from "react";
import { processManagement, runtimeConfigurable, useData } from "../../store/data";
import { ui, useUi } from "../../store/ui";
import { navigate, useRoute } from "../../lib/route";
import { mergeWorkers, workerStatus, type WorkerRow } from "../../lib/workers";
import { duration, plural } from "../../lib/time";
import { Toolbar } from "../../components/Toolbar";
import { Table, type Column } from "../../components/Table";
import { StatusDot } from "../../components/StatusDot";
import { SearchField } from "../../components/SearchField";
import { EmptyState } from "../../components/EmptyState";
import { Button } from "../../components/Button";
import { InspectorToggle } from "../../components/Inspector";
import { WorkerInspector } from "./WorkerInspector";

function upSince(row: WorkerRow): number | null {
  if (row.process) return row.process.status === "running" ? row.process.started : null;
  return row.sessions.length ? Math.min(...row.sessions.map((s) => s.started)) : null;
}

function heartbeat(row: WorkerRow): string {
  if (!row.sessions.length) return "—";
  const beat = Math.min(...row.sessions.map((s) => s.last_beat));
  return beat < 1 ? "Just now" : `${Math.round(beat)} s ago`;
}

const COLUMNS: Column<WorkerRow>[] = [
  { key: "name", title: "Name", render: (w) => w.name },
  { key: "kind", title: "Kind", width: "80px", render: (w) => (w.kind === "engine" ? "Engine" : "Worker"), hideBelow: 1000 },
  { key: "language", title: "Language", width: "100px", render: (w) => w.language || "—", hideBelow: 760 },
  { key: "status", title: "Status", width: "110px", render: (w) => <StatusDot status={workerStatus(w)} /> },
  {
    key: "up",
    title: "Up",
    width: "90px",
    render: (w) => {
      const since = upSince(w);
      return <span className="num">{since ? duration(Date.now() / 1000 - since) : "—"}</span>;
    },
    hideBelow: 760,
  },
  { key: "restarts", title: "Restarts", width: "80px", numeric: true, render: (w) => w.process?.restarts ?? "—", hideBelow: 1200 },
  { key: "sessions", title: "Sessions", width: "76px", numeric: true, render: (w) => w.sessions.length, hideBelow: 1200 },
  { key: "beat", title: "Heartbeat", width: "100px", render: (w) => <span className="num">{heartbeat(w)}</span>, hideBelow: 1000 },
];

export function WorkersPane() {
  const sessions = useData((s) => s.workers);
  const processes = useData((s) => s.processes);
  const managed = useData(processManagement);
  const configurable = useData(runtimeConfigurable);
  const query = (useUi((s) => s.search.workers) ?? "").toLowerCase();
  const route = useRoute();
  const [scrolled, setScrolled] = useState(false);
  const rows = useMemo(
    () => mergeWorkers(managed ? (processes ?? []) : [], sessions ?? []).filter((w) => !query || w.name.toLowerCase().includes(query)),
    [managed, processes, sessions, query],
  );
  const current = rows.find((w) => w.name === route.id) ?? null;
  return (
    <div className="pane">
      <div className="column">
        <Toolbar
          title="Workers"
          subtitle={<span className="num">{plural(rows.length, "worker")}</span>}
          sidebarToggle
          scrolled={scrolled}
          status
          trailing={
            <>
              <SearchField value={query} onChange={(v) => ui.setSearch("workers", v)} placeholder="Search Workers" />
              {configurable && <Button onClick={() => ui.openSheet("addWorker")}>Add Worker…</Button>}
              <InspectorToggle />
            </>
          }
        />
        <Table
          label="Workers"
          rows={rows}
          rowId={(w) => w.name}
          columns={COLUMNS}
          selected={route.id ?? null}
          onSelect={(id) => navigate(id ? { pane: "workers", id } : { pane: "workers" }, true)}
          onScrolled={setScrolled}
          empty={<EmptyState title={query ? "No Results" : "No Workers"}>{!query && "Workers appear here when they connect to the engine."}</EmptyState>}
        />
      </div>
      <WorkerInspector row={current} managed={managed} configurable={configurable} />
    </div>
  );
}
