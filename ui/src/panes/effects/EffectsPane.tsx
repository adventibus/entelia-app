// Effects: name, version, policy, how many worker sessions serve it, how many agents import it.
import { useMemo, useState } from "react";
import type { DefinitionRow } from "../../api/types";
import { BUILTIN_EFFECTS, defKey, importers } from "../../lib/effects";
import { useData } from "../../store/data";
import { ui, useUi } from "../../store/ui";
import { navigate, useRoute } from "../../lib/route";
import { definitionStatus, policyWord } from "../../lib/status";
import { plural } from "../../lib/time";
import { Toolbar } from "../../components/Toolbar";
import { Table, type Column } from "../../components/Table";
import { StatusDot } from "../../components/StatusDot";
import { SearchField } from "../../components/SearchField";
import { EmptyState } from "../../components/EmptyState";
import { InspectorToggle } from "../../components/Inspector";
import { EffectInspector } from "./EffectInspector";

export function EffectsPane() {
  const effects = useData((s) => s.effects);
  const agents = useData((s) => s.agents);
  const query = (useUi((s) => s.search.effects) ?? "").toLowerCase();
  const route = useRoute();
  const [scrolled, setScrolled] = useState(false);
  const rows = useMemo(() => (effects ?? []).filter((e) => !query || `${e.name} ${e.description}`.toLowerCase().includes(query)), [effects, query]);
  const selected = route.id && !route.id.includes("@") ? (rows.filter((e) => e.name === route.id).map(defKey).pop() ?? null) : (route.id ?? null);
  const current = rows.find((e) => defKey(e) === selected) ?? null;

  const columns = useMemo<Column<DefinitionRow>[]>(
    () => [
      { key: "name", title: "Name", render: (e) => e.name },
      { key: "version", title: "Version", width: "90px", render: (e) => <span className="num">{e.version}</span> },
      { key: "policy", title: "Policy", width: "130px", render: (e) => policyWord(e.policy), hideBelow: 760 },
      {
        key: "workers",
        title: "Workers",
        width: "110px",
        render: (e) =>
          BUILTIN_EFFECTS.has(e.name) ? <span className="secondary">Engine</span> : e.served_by.length ? <span className="num">{e.served_by.length}</span> : <StatusDot status={definitionStatus(e)} />,
      },
      { key: "used", title: "Imported By", width: "100px", numeric: true, render: (e) => importers(e, "effect", agents ?? []).length, hideBelow: 1000 },
    ],
    [agents],
  );

  return (
    <div className="pane">
      <div className="column">
        <Toolbar
          title="Effects"
          subtitle={effects ? <span className="num">{plural(effects.length, "effect")}</span> : undefined}
          sidebarToggle
          scrolled={scrolled}
          status
          trailing={
            <>
              <SearchField value={query} onChange={(v) => ui.setSearch("effects", v)} placeholder="Search Effects" />
              <InspectorToggle />
            </>
          }
        />
        <Table
          label="Effects"
          rows={rows}
          rowId={defKey}
          columns={columns}
          selected={selected}
          onSelect={(id) => navigate(id ? { pane: "effects", id } : { pane: "effects" }, true)}
          onScrolled={setScrolled}
          empty={<EmptyState title={query ? "No Results" : "No Effects"}>{!query && "Effects appear when a worker or a client publishes them."}</EmptyState>}
        />
      </div>
      <EffectInspector effect={current} />
    </div>
  );
}
