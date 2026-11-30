// It Ran…: the person records that an unknown call ran and gives the value it returned. The engine keeps
// this as a decision, never as a fact; a later real report is still journaled.
import { useMemo, useState } from "react";
import type { SheetComponentProps } from "../../shell/SheetHost";
import { actions } from "../../store/actions";
import { useOperation } from "../../lib/operation";
import { parseJson } from "../../lib/json";
import { Sheet } from "../../components/Sheet";
import { FormRow, TextArea } from "../../components/Field";

export function DecideSheet({ props, instant, open, onClose }: SheetComponentProps) {
  const { run, invocation, effect } = props as { run: string; invocation: string; effect: string };
  const [text, setText] = useState("null");
  const { busy, run: send } = useOperation();
  const parsed = useMemo(() => parseJson(text), [text]);
  return (
    <Sheet
      open={open}
      instant={instant}
      title={`What Did ${effect} Return?`}
      submitLabel="Record as Done"
      busy={busy}
      canSubmit={parsed.ok}
      onClose={onClose}
      onSubmit={async () => {
        if (!parsed.ok) return;
        const done = await send((op) => actions.decide(run, invocation, "ok", parsed.value, op));
        if (done !== undefined) onClose();
      }}
    >
      <FormRow label="Value:" htmlFor="decide-value" hint={parsed.ok ? "JSON. Recorded as your decision, not as a report." : parsed.error}>
        <TextArea id="decide-value" value={text} aria-invalid={!parsed.ok} autoFocus onChange={(e) => setText(e.target.value)} />
      </FormRow>
    </Sheet>
  );
}
