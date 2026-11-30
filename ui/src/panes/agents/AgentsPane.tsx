// Agents: the published definitions as a table with an inspector on the selected one (Docker Desktop).
import { useMemo, useState } from "react";
import type { DefinitionRow } from "../../api/types";
import { useData } from "../../store/data";
import { ui, useUi } from "../../store/ui";
import { navigate, useRoute } from "../../lib/route";
import { defKey } from "../../lib/effects";
import { definitionStatus } from "../../lib/status";
import { plural } from "../../lib/time";
import { Toolbar } from "../../components/Toolbar";
import { Table, type Column } from "../../components/Table";
import { StatusDot } from "../../components/StatusDot";
import { SearchField } from "../../components/SearchField";
import { EmptyState } from "../../components/EmptyState";
import { InspectorToggle } from "../../components/Inspector";
import { AgentInspector } from "./AgentInspector";

/** Problems the compiler's analysis found: states it cannot reach, states that cannot reach finish. */
export const problems = (a: DefinitionRow) => (a.analysis?.unreachable.length ?? 0) + (a.analysis?.cannot_finish.length ?? 0);

const COLUMNS: Column<DefinitionRow>[] = [
  { key: "name", title: "Name", render: (a) => a.name },
  { key: "version", title: "Version", width: "90px", render: (a) => <span className="num">{a.version}</span> },
  { key: "states", title: "States", width: "76px", numeric: true, render: (a) => Object.keys(a.graph ?? {}).length, hideBelow: 760 },
  { key: "imports", title: "Imports", width: "80px", numeric: true, render: (a) => Object.keys(a.imports ?? {}).length, hideBelow: 1000 },
  {
    key: "analysis",
    title: "Analysis",
    width: "110px",
    render: (a) => (problems(a) ? <span className="insp-problem num">{plural(problems(a), "warning")}</span> : <span className="secondary">OK</span>),
    hideBelow: 1200,
  },
  { key: "status", title: "Status", width: "120px", render: (a) => <StatusDot status={definitionStatus(a)} /> },
];

export function AgentsPane() {
  const agents = useData((s) => s.agents);
  const query = (useUi((s) => s.search.agents) ?? "").toLowerCase();
  const route = useRoute();
  const [scrolled, setScrolled] = useState(false);
  const rows = useMemo(() => (agents ?? []).filter((a) => !query || `${a.name} ${a.description}`.toLowerCase().includes(query)), [agents, query]);
  // A route may name an agent without its version (from ⌘K): select its newest row.
  const selected = route.id && !route.id.includes("@") ? (rows.filter((a) => a.name === route.id).map(defKey).pop() ?? null) : (route.id ?? null);
  const select = (id: string | null) => navigate(id ? { pane: "agents", id } : { pane: "agents" }, true);
  const current = rows.find((a) => defKey(a) === selected) ?? null;
  return (
    <div className="pane">
      <div className="column">
        <Toolbar
          title="Agents"
          subtitle={agents ? <span className="num">{plural(agents.length, "agent")}</span> : undefined}
          sidebarToggle
          scrolled={scrolled}
          status
          trailing={
            <>
              <SearchField value={query} onChange={(v) => ui.setSearch("agents", v)} placeholder="Search Agents" />
              <InspectorToggle />
            </>
          }
        />
        <Table
          label="Agents"
          rows={rows}
          rowId={defKey}
          columns={COLUMNS}
          selected={selected}
          onSelect={select}
          onScrolled={setScrolled}
          empty={<EmptyState title={query ? "No Results" : "No Agents"}>{!query && "Agents appear when a worker or a client publishes them."}</EmptyState>}
        />
      </div>
      <AgentInspector agent={current} />
    </div>
  );
}
