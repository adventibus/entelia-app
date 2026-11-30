// New Run…: agent, an optional name, the input as JSON. Starting opens the new run.
import { useMemo, useState } from "react";
import type { SheetComponentProps } from "../../shell/SheetHost";
import { useData } from "../../store/data";
import { actions } from "../../store/actions";
import { navigate } from "../../lib/route";
import { parseJson } from "../../lib/json";
import { newRunId } from "../../lib/operation";
import { Sheet } from "../../components/Sheet";
import { FormRow, TextArea, TextField } from "../../components/Field";
import { PopUpButton } from "../../components/PopUpButton";

export function NewRunSheet({ props, instant, open, onClose }: SheetComponentProps) {
  const agents = useData((s) => s.agents);
  // Snapshot of the choices when the sheet opened: a poll must not change the list under the pointer.
  const [names] = useState(() => [...new Set((agents ?? []).filter((a) => a.lifecycle === "active" || a.lifecycle === "deprecated").map((a) => a.name))].sort());
  const [agent, setAgent] = useState(() => (typeof props.agent === "string" ? props.agent : (names[0] ?? "")));
  const [name, setName] = useState("");
  const [input, setInput] = useState("{}");
  const [busy, setBusy] = useState(false);
  // Without a name the run gets an id chosen here, once per agent: starting is idempotent by run id, so a
  // retry after a lost answer opens the same run instead of starting a second one.
  const auto = useMemo(() => newRunId(agent), [agent]);
  const parsed = useMemo(() => parseJson(input), [input]);
  const nameOk = !name || /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name);

  async function submit() {
    if (!parsed.ok) return;
    setBusy(true);
    const started = await actions.startRun(agent, parsed.value, name || auto);
    setBusy(false);
    if (started) {
      onClose();
      navigate({ pane: "runs", id: started.run });
    }
  }

  return (
    <Sheet open={open} instant={instant} title="New Run" submitLabel="Start" onSubmit={submit} onClose={onClose} busy={busy} canSubmit={Boolean(agent) && parsed.ok && nameOk}>
      <FormRow label="Agent:" htmlFor="new-run-agent">
        {names.length ? (
          <PopUpButton id="new-run-agent" label="Agent" value={agent} options={names.map((n) => ({ value: n, label: n }))} onChange={setAgent} />
        ) : (
          <span className="secondary">No agents are registered.</span>
        )}
      </FormRow>
      <FormRow label="Name:" htmlFor="new-run-name" hint={nameOk ? "Optional. Becomes the run's ID." : "Letters, digits, dots, dashes and underscores."}>
        <TextField id="new-run-name" value={name} placeholder={auto} aria-invalid={!nameOk} onChange={(e) => setName(e.target.value)} />
      </FormRow>
      <FormRow label="Input:" htmlFor="new-run-input" hint={parsed.ok ? "JSON." : parsed.error}>
        <TextArea
          id="new-run-input"
          value={input}
          aria-invalid={!parsed.ok}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            // Return inserts a line in the JSON; ⌘Return starts the run.
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              void submit();
            }
          }}
        />
      </FormRow>
    </Sheet>
  );
}
