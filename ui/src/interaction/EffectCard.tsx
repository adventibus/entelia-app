// An action that may or may not have happened, and what the person found when they looked.
import { useId, useState } from "react";
import { Button } from "../components/Button";
import { TextArea } from "../components/Field";
import { Icon } from "../components/Icon";
import { draft } from "../lib/drafts";
import { actionOf } from "../lib/effects";
import { core } from "../store/core";
import { useApp, type Resolving, type SessionEffect } from "../store/state";
import { ActionInput } from "./ActionInput";

const MOST = 1_024;

export function EffectCard({ e }: { e: SessionEffect }) {
  const action = useApp((s) => s.resolving[e.call_id]);
  const id = useId();
  const key = `effect/${e.call_id}`;
  const [text, setText] = useState(() => draft.get(key));
  const { title, input, cut } = actionOf(e);
  const busy = action?.state === "sending" || action?.state === "slow";
  const say = (disposition: "happened" | "not_happened") => void core.resolveEffect(e, disposition, text.trim());
  return (
    <section className="prompt prompt-grant" data-kind="effect" aria-labelledby={`${id}-t`}>
      <div id={`${id}-t`} className="prompt-title">
        <Icon name="question" />
        This may or may not have happened
      </div>
      <div className="prompt-input selectable">
        <p>
          <span className="meta">What was asked: </span>
          {title[0]!.toLowerCase() + title.slice(1)}
        </p>
        {input === null ? <p className="meta">What exactly it was asked to do was too long to keep. The step in its conversation has it.</p> : <ActionInput input={input} />}
        {cut && <p className="meta unsure">This is only its beginning. The step in its conversation has all of it.</p>}
      </div>
      {!e.resolvable ? (
        <p className="prompt-text">It is not repeated. Its conversation or task has ended, so it cannot be settled here any more. Look yourself whether it happened.</p>
      ) : (
        <>
          <p className="prompt-text">
            The answer to it was lost. It is not repeated automatically, and the agent may not do the same again until you say what became of it. Look where it would have had its effect first.
          </p>
          {action && <State action={action} />}
          <div className="prompt-form">
            <label className="meta" htmlFor={`${id}-e`}>
              What you looked at (kept, and told to the agent: no passwords)
            </label>
            <TextArea
              id={`${id}-e`}
              className="prompt-answer"
              rows={1}
              maxLength={MOST}
              value={text}
              disabled={busy}
              onChange={(x) => {
                setText(x.target.value);
                draft.set(key, x.target.value);
              }}
            />
            <div className="prompt-actions">
              <Button disabled={busy} onClick={() => say("happened")}>
                It happened
              </Button>
              <Button disabled={busy} onClick={() => say("not_happened")}>
                It did not happen
              </Button>
            </div>
            <p className="meta">Neither repeats it. After “It did not happen” the agent may ask to do it again, as a new action.</p>
          </div>
        </>
      )}
    </section>
  );
}

function State({ action }: { action: Resolving }) {
  switch (action.state) {
    case "sending":
      return <p className="prompt-state" role="status">Recording your answer…</p>;
    case "slow":
      return <p className="prompt-state" role="status">Your answer is kept. It is recorded as soon as the record of actions can be used.</p>;
    case "unsure":
      return <p className="prompt-state" role="alert">Whether your answer was recorded is not known. If this stays here, choose again: it is recorded once only.</p>;
    default:
      return (
        <p className="prompt-state prompt-bad" role="alert">
          {action.error}
        </p>
      );
  }
}
