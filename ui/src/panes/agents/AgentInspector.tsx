// The selected agent: what it does, its declared graph (each state, where it may go, what it may start),
// the compiler's analysis, its imports and who serves them, who imports it, and its lifecycle. New Run…
// starts it.
import type { DefinitionRow, Import } from "../../api/types";
import { useData } from "../../store/data";
import { ui } from "../../store/ui";
import { BUILTIN_EFFECTS, defKey, importers } from "../../lib/effects";
import { definitionStatus } from "../../lib/status";
import { formatRoute } from "../../lib/route";
import { stateOrder } from "../runs/graph/layout";
import { Inspector, InspectorSection, FactList, InspectorEmpty } from "../../components/Inspector";
import { StatusDot } from "../../components/StatusDot";
import { Button } from "../../components/Button";
import "./AgentInspector.css";

const LIFECYCLE: Record<string, string> = {
  active: "Active: new runs may use it.",
  deprecated: "Deprecated: it still works; new work should move on.",
  draining: "Disabled: running work finishes; nothing new starts.",
  retired: "Disabled: nothing uses it any more.",
};

function ImportRow({ alias, imp, agents, effects }: { alias: string; imp: Import; agents: DefinitionRow[]; effects: DefinitionRow[] }) {
  const isEffect = "effect" in imp;
  const name = isEffect ? imp.effect : imp.agent;
  const rows = (isEffect ? effects : agents).filter((d) => d.name === name);
  const served = rows.some((d) => d.served_by.length > 0) || (isEffect && BUILTIN_EFFECTS.has(name));
  return (
    <li className="insp-req">
      <span className="secondary">{alias}: </span>
      <a href={formatRoute({ pane: isEffect ? "effects" : "agents", id: name })}>{name}</a> <span className="secondary">{imp.range}</span>
      <div className={rows.length && served ? "secondary" : "insp-problem"}>
        {!rows.length ? "Not published" : served ? `${isEffect ? "Effect" : "Agent"}, served` : "No worker serves it"}
      </div>
    </li>
  );
}

export function AgentInspector({ agent }: { agent: DefinitionRow | null }) {
  const agents = useData((s) => s.agents) ?? [];
  const effects = useData((s) => s.effects) ?? [];
  if (!agent) {
    return (
      <Inspector label="Inspector">
        <InspectorEmpty>Select an agent to see its graph, imports and analysis.</InspectorEmpty>
      </Inspector>
    );
  }
  const graph = agent.graph ?? {};
  const order = stateOrder(agent.start ? { start: agent.start, states: graph } : undefined);
  const imports = Object.entries(agent.imports ?? {});
  const usedBy = importers(agent, "agent", agents);
  const unreachable = agent.analysis?.unreachable ?? [];
  const cannotFinish = agent.analysis?.cannot_finish ?? [];
  return (
    <Inspector label="Inspector">
      <InspectorSection
        title="Agent"
        actions={
          <Button disabled={agent.lifecycle === "retired" || agent.lifecycle === "draining"} onClick={() => ui.openSheet("newRun", { agent: agent.name })}>
            New Run…
          </Button>
        }
      >
        <p className="insp-title">{agent.name}</p>
        {agent.description && <p className="secondary">{agent.description}</p>}
        <FactList
          facts={[
            ["Version", agent.version],
            ["Status", <StatusDot status={definitionStatus(agent)} />],
            ["Starts at", agent.start ?? "—"],
            ["Workers", <span className="num">{agent.served_by.length}</span>],
            ["Digest", <span className="mono ellipsis selectable" title={agent.digest}>{agent.digest.replace(/^sha256:/, "").slice(0, 12)}</span>],
          ]}
        />
      </InspectorSection>
      <InspectorSection title="States">
        <ol className="agent-states">
          {order.map((name) => {
            const s = graph[name];
            const uses = Object.entries(s?.uses ?? {});
            return (
              <li key={name} className={unreachable.includes(name) || cannotFinish.includes(name) ? "agent-state-warn" : undefined}>
                <b>{name}</b>
                <div className="secondary">→ {s?.to.length ? s.to.join(", ") : "nowhere"}</div>
                {uses.length > 0 && <div className="secondary">May start: {uses.map(([alias, max]) => `${alias} ×${max}`).join(", ")}</div>}
              </li>
            );
          })}
        </ol>
      </InspectorSection>
      {(unreachable.length > 0 || cannotFinish.length > 0) && (
        <InspectorSection title="Analysis">
          <ul className="insp-list">
            {unreachable.length > 0 && <li className="insp-problem">Never reached from {agent.start}: {unreachable.join(", ")}</li>}
            {cannotFinish.length > 0 && <li className="insp-problem">Cannot reach finish: {cannotFinish.join(", ")}</li>}
          </ul>
        </InspectorSection>
      )}
      <InspectorSection title="Imports">
        {imports.length ? (
          <ul className="insp-list">
            {imports.map(([alias, imp]) => (
              <ImportRow key={alias} alias={alias} imp={imp} agents={agents} effects={effects} />
            ))}
          </ul>
        ) : (
          <p className="secondary">None.</p>
        )}
      </InspectorSection>
      {usedBy.length > 0 && (
        <InspectorSection title="Imported By">
          <ul className="insp-list">
            {usedBy.map((a) => (
              <li key={defKey(a)}>
                <a href={formatRoute({ pane: "agents", id: defKey(a) })}>{a.name}</a> <span className="secondary">{a.version}</span>
              </li>
            ))}
          </ul>
        </InspectorSection>
      )}
      <InspectorSection title="Lifecycle">
        <p className="secondary">{LIFECYCLE[agent.lifecycle] ?? agent.lifecycle}</p>
      </InspectorSection>
    </Inspector>
  );
}
