// Add Worker…: a worker the desktop app starts, restarts and stops with the engine, saved in its config.
import { useState } from "react";
import type { SheetComponentProps } from "../../shell/SheetHost";
import { actions } from "../../store/actions";
import { Sheet } from "../../components/Sheet";
import { FormRow, TextField } from "../../components/Field";
import { PopUpButton } from "../../components/PopUpButton";
import { Switch } from "../../components/Switch";

type Kind = "python" | "builtin" | "command";
const KINDS: { value: Kind; label: string }[] = [
  { value: "python", label: "Your Python Code" },
  { value: "builtin", label: "Built-in Effects" },
  { value: "command", label: "Any Program" },
];
const BUILTINS = [
  { id: "llm", label: "Language models" },
  { id: "workspace", label: "Workspace files" },
  { id: "sandbox", label: "Sandboxed commands" },
  { id: "mcp", label: "MCP servers" },
];
const NAME = /^[a-z0-9][a-z0-9-]{0,62}$/;

export function AddWorkerSheet({ instant, open, onClose }: SheetComponentProps) {
  const [kind, setKind] = useState<Kind>("python");
  const [name, setName] = useState("");
  const [agents, setAgents] = useState("");
  const [effects, setEffects] = useState("");
  const [modules, setModules] = useState<string[]>(["workspace"]);
  const [command, setCommand] = useState("");
  const [copies, setCopies] = useState("1");
  const [busy, setBusy] = useState(false);
  const replicas = Number(copies);
  const valid =
    NAME.test(name) &&
    Number.isInteger(replicas) &&
    replicas >= 1 &&
    replicas <= 16 &&
    (kind === "python" ? Boolean(agents.trim() || effects.trim()) : kind === "builtin" ? modules.length > 0 : Boolean(command.trim()));

  async function submit() {
    const spec: Record<string, unknown> = { kind, name, replicas };
    if (kind === "python") Object.assign(spec, { agents: agents.trim(), effects: effects.trim() });
    if (kind === "builtin") spec.modules = modules;
    if (kind === "command") spec.command = command.trim();
    setBusy(true);
    const rows = await actions.addWorker(spec);
    setBusy(false);
    if (rows) onClose();
  }

  return (
    <Sheet open={open} instant={instant} title="Add Worker" submitLabel="Add" busy={busy} canSubmit={valid} onClose={onClose} onSubmit={submit} wide>
      <FormRow label="Kind:" htmlFor="worker-kind">
        <PopUpButton id="worker-kind" label="Kind" value={kind} options={KINDS} onChange={(v) => setKind(v as Kind)} />
      </FormRow>
      <FormRow label="Name:" htmlFor="worker-name" hint={!name || NAME.test(name) ? "Lowercase letters, digits and dashes." : "Use lowercase letters, digits and dashes."}>
        <TextField id="worker-name" value={name} placeholder="my-worker" aria-invalid={Boolean(name) && !NAME.test(name)} onChange={(e) => setName(e.target.value)} />
      </FormRow>
      {kind === "python" && (
        <>
          <FormRow label="Agents:" htmlFor="worker-agents" hint="module:Class, comma separated.">
            <TextField id="worker-agents" className="mono" value={agents} placeholder="myapp.agents:Survey" onChange={(e) => setAgents(e.target.value)} />
          </FormRow>
          <FormRow label="Effects:" htmlFor="worker-effects" hint="module or module:function, comma separated.">
            <TextField id="worker-effects" className="mono" value={effects} placeholder="myapp.effects" onChange={(e) => setEffects(e.target.value)} />
          </FormRow>
        </>
      )}
      {kind === "builtin" && (
        <FormRow label="Effects:">
          {BUILTINS.map((b) => (
            <label key={b.id} className="switch-row">
              <Switch
                label={b.label}
                checked={modules.includes(b.id)}
                onChange={(on) => setModules((m) => (on ? [...m, b.id] : m.filter((x) => x !== b.id)))}
              />
              {b.label}
            </label>
          ))}
        </FormRow>
      )}
      {kind === "command" && (
        <FormRow label="Command:" htmlFor="worker-command" hint="Runs with ENTELIA_URL and ENTELIA_TOKEN set.">
          <TextField id="worker-command" className="mono" value={command} placeholder="node worker.js" onChange={(e) => setCommand(e.target.value)} />
        </FormRow>
      )}
      <FormRow label="Copies:" htmlFor="worker-copies">
        <TextField id="worker-copies" className="num" inputMode="numeric" value={copies} style={{ width: 64 }} onChange={(e) => setCopies(e.target.value)} />
      </FormRow>
    </Sheet>
  );
}
