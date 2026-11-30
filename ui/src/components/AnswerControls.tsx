// Answer controls from the task's schema: No/Yes for booleans (Yes is the default), one button per value
// for small enums, a pop-up for longer ones, a field for numbers and text, JSON otherwise. The default is
// prefilled. The draft lives in the UI store, so a reload never resets what the person typed.
import { useState, type FormEvent } from "react";
import type { Task } from "../api/types";
import { parseJson, pretty } from "../lib/json";
import { parseField, schemaToControl, valueLabel } from "../lib/schema";
import { actions } from "../store/actions";
import { useOperation } from "../lib/operation";
import { ui, useUi } from "../store/ui";
import { Button } from "./Button";
import { TextArea, TextField } from "./Field";
import { PopUpButton } from "./PopUpButton";
import "./AnswerControls.css";

function initialDraft(task: Task): string {
  const d = task.default;
  if (d === null || d === undefined) return "";
  const control = schemaToControl(task.schema);
  if (control.kind === "json") return pretty(d);
  if (control.kind === "popup") return JSON.stringify(d);
  return typeof d === "string" ? d : JSON.stringify(d);
}

export function AnswerControls({ task }: { task: Task }) {
  const id = task.id;
  const control = schemaToControl(task.schema);
  const draft = useUi((s) => s.drafts[id]) ?? initialDraft(task);
  // One operation per task: a retry after a lost answer is the same answer on the engine.
  const { busy, run } = useOperation();
  const [error, setError] = useState<string | null>(null);

  async function send(value: unknown) {
    const done = await run((op) => actions.answer(task.run, id, value, op));
    if (done !== undefined) ui.clearDraft(id);
  }

  if (control.kind === "boolean") {
    const yesDefault = task.default !== false;
    return (
      <div className="answer-row" role="group" aria-label="Answer">
        <Button disabled={busy} variant={yesDefault ? "push" : "prominent"} onClick={() => void send(false)}>
          No
        </Button>
        <Button disabled={busy} variant={yesDefault ? "prominent" : "push"} onClick={() => void send(true)}>
          Yes
        </Button>
      </div>
    );
  }

  if (control.kind === "buttons") {
    return (
      <div className="answer-row" role="group" aria-label="Answer">
        {control.values.map((v) => (
          <Button key={valueLabel(v)} disabled={busy} variant={task.default === v ? "prominent" : "push"} onClick={() => void send(v)}>
            {valueLabel(v)}
          </Button>
        ))}
      </div>
    );
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (control.kind === "popup") {
      const parsed = parseJson(draft);
      if (!draft || !parsed.ok) return setError("Choose a value.");
      return void send(parsed.value);
    }
    if (control.kind === "field") {
      const parsed = parseField(control.type, draft);
      if (!parsed.ok) return setError(parsed.error);
      return void send(parsed.value);
    }
    const parsed = parseJson(draft);
    if (!parsed.ok) return setError(parsed.error);
    void send(parsed.value);
  };

  return (
    <form className="answer" onSubmit={submit} aria-label="Answer">
      <div className={control.kind === "json" ? "answer-col" : "answer-row"}>
        {control.kind === "popup" && (
          <PopUpButton
            label="Answer"
            value={draft}
            options={control.values.map((v) => ({ value: JSON.stringify(v), label: valueLabel(v) }))}
            onChange={(v) => ui.setDraft(id, v)}
          />
        )}
        {control.kind === "field" && (
          <TextField
            aria-label="Answer"
            inputMode={control.type === "string" ? "text" : "decimal"}
            value={draft}
            aria-invalid={Boolean(error)}
            onChange={(e) => ui.setDraft(id, e.target.value)}
          />
        )}
        {control.kind === "json" && (
          <TextArea aria-label="Answer as JSON" value={draft} aria-invalid={Boolean(error)} onChange={(e) => ui.setDraft(id, e.target.value)} />
        )}
        <Button type="submit" variant="prominent" disabled={busy}>
          Answer
        </Button>
      </div>
      {error && <p className="answer-error">{error}</p>}
    </form>
  );
}
