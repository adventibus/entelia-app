// The selected effect: policy (and what it means when a worker is lost), reconcile support, declared
// timeout and workspace access, the sessions serving it, the agents importing it, its input schema.
import type { DefinitionRow } from "../../api/types";
import { useData } from "../../store/data";
import { POLICY_EXPLAINED, definitionStatus, policyWord } from "../../lib/status";
import { BUILTIN_EFFECTS, defKey, importers, servers } from "../../lib/effects";
import { formatRoute } from "../../lib/route";
import { pretty } from "../../lib/json";
import { Inspector, InspectorSection, FactList, InspectorEmpty } from "../../components/Inspector";
import { StatusDot } from "../../components/StatusDot";
import { Disclosure } from "../../components/Disclosure";
import { CodeBlock } from "../../components/CodeBlock";

const LIFECYCLE: Record<string, string> = {
  active: "Active: agents may use it.",
  deprecated: "Deprecated: it still works; agents should move on.",
  draining: "Disabled: running calls finish; nothing new starts.",
  retired: "Disabled: nothing uses it any more.",
};

export function EffectInspector({ effect }: { effect: DefinitionRow | null }) {
  const workers = useData((s) => s.workers) ?? [];
  const agents = useData((s) => s.agents) ?? [];
  const detail = useData((s) => (effect ? s.definitions[`effect:${defKey(effect)}`] : undefined));
  if (!effect) {
    return (
      <Inspector label="Inspector">
        <InspectorEmpty>Select an effect to see its policy, workers and importers.</InspectorEmpty>
      </Inspector>
    );
  }
  const builtin = BUILTIN_EFFECTS.has(effect.name);
  const by = servers(effect, workers);
  const usedBy = importers(effect, "effect", agents);
  const d = detail?.definition;
  return (
    <Inspector label="Inspector">
      <InspectorSection title="Effect">
        <p className="insp-title">{effect.name}</p>
        {effect.description && <p className="secondary">{effect.description}</p>}
        <FactList
          facts={[
            ["Version", effect.version],
            ["Status", <StatusDot status={definitionStatus(effect, builtin)} />],
            ["Reconciles", d ? (d.reconcile ? "Yes" : "No") : "—"],
            ["Workspace", d?.workspace ? (d.workspace === "none" ? "None" : d.workspace) : "—"],
            ["Timeout", d?.timeout ? `${d.timeout} s (declared)` : "—"],
          ]}
        />
      </InspectorSection>
      <InspectorSection title={`Policy: ${policyWord(effect.policy)}`}>
        <p className="secondary">{POLICY_EXPLAINED[effect.policy ?? ""] ?? "—"}</p>
      </InspectorSection>
      <InspectorSection title="Served By">
        {builtin ? (
          <p className="secondary">The engine (people answer it in Needs You).</p>
        ) : by.length ? (
          <ul className="insp-list">
            {by.map((w) => (
              <li key={w.session}>
                <a href={formatRoute({ pane: "workers", id: w.worker || w.session })}>{w.worker || w.session}</a>
              </li>
            ))}
          </ul>
        ) : (
          <StatusDot status={definitionStatus({ ...effect, served_by: [] })} />
        )}
      </InspectorSection>
      <InspectorSection title="Imported By">
        {usedBy.length ? (
          <ul className="insp-list">
            {usedBy.map((a) => (
              <li key={defKey(a)}>
                <a href={formatRoute({ pane: "agents", id: defKey(a) })}>{a.name}</a> <span className="secondary">{a.version}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="secondary">No agent imports it.</p>
        )}
      </InspectorSection>
      {effect.input_schema && (
        <InspectorSection>
          <Disclosure label="Input Schema">
            <CodeBlock>{pretty(effect.input_schema)}</CodeBlock>
          </Disclosure>
        </InspectorSection>
      )}
      <InspectorSection title="Lifecycle">
        <p className="secondary">{LIFECYCLE[effect.lifecycle] ?? effect.lifecycle}</p>
      </InspectorSection>
    </Inspector>
  );
}
