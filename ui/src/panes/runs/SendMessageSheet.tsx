import { useState } from "react";
import type { SheetComponentProps } from "../../shell/SheetHost";
import { actions } from "../../store/actions";
import { useOperation } from "../../lib/operation";
import { Sheet } from "../../components/Sheet";
import { FormRow, TextArea } from "../../components/Field";

export function SendMessageSheet({ props, instant, open, onClose }: SheetComponentProps) {
  const { run, agent, label } = props as { run: string; agent: string; label: string };
  const [message, setMessage] = useState("");
  const { busy, run: send } = useOperation();
  return (
    <Sheet
      open={open}
      instant={instant}
      title={`Send a Message to ${label}`}
      submitLabel="Send"
      busy={busy}
      canSubmit={message.trim().length > 0}
      onClose={onClose}
      onSubmit={async () => {
        const done = await send((op) => actions.signal(run, agent, "USR", message, op));
        if (done !== undefined) onClose();
      }}
    >
      <FormRow label="Message:" htmlFor="send-message">
        <TextArea id="send-message" className="field" value={message} autoFocus onChange={(e) => setMessage(e.target.value)} />
      </FormRow>
    </Sheet>
  );
}
