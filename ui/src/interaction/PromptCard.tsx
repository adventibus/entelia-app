// A question of the agent's, and the person's answer to it.
import { useEffect, useId, useState, type FormEvent } from "react";
import { Button } from "../components/Button";
import { TextArea } from "../components/Field";
import { ExternalLink } from "../components/Markdown";
import { draft } from "../lib/drafts";
import { readPrompt, shortened, type Ask } from "../lib/prompts";
import { command, imperative, permission } from "../lib/tools";
import { callOf } from "../lib/asking";
import type { ToolCall } from "../api/types";
import { core } from "../store/core";
import { useApp, type PromptAction, type SessionPrompt } from "../store/state";

function ToolInput({ ask, call }: { ask: Extract<Ask, { kind: "approval" }>; call: ToolCall | null }) {
  const input = ask.input ?? call?.input;
  if (!input)
    return (
      <div className="prompt-input">
        <pre className="selectable">{ask.raw}</pre>
        <p className="unsure">This is only the beginning of it. Open its conversation to see all of it before you allow it.</p>
      </div>
    );
  const { argv, path, ...rest } = input as { argv?: unknown; path?: unknown };
  const main = argv !== undefined ? command(argv) : typeof path === "string" ? path : "";
  const others = Object.entries(rest);
  return (
    <div className="prompt-input selectable">
      {main && <pre>{main}</pre>}
      {others.map(([k, v]) => (
        <div key={k} className="prompt-field">
          <span className="meta">{k === "text" ? "Content" : k}</span>
          <pre>{typeof v === "string" ? v : JSON.stringify(v, null, 2)}</pre>
        </div>
      ))}
    </div>
  );
}

const SAID: Record<string, string> = { yes: "Allowed", no: "Not allowed" };

function Settled({ p, ask, action }: { p: SessionPrompt; ask: Ask; action: PromptAction | undefined }) {
  const me = useApp((s) => s.me?.principal);
  if (p.status === "withdrawn") return <p className="prompt-state">No longer asked: the work it was for has stopped.{action && " Your answer was not used."}</p>;
  // settled, but what was answered and by whom is not for this person to see
  if (p.by === undefined) return <p className="prompt-state">Already answered.{action && action.state !== "done" && " Your answer was not used."}</p>;
  const answer = typeof p.answer === "string" ? p.answer : JSON.stringify(p.answer);
  const said = ask.kind === "question" ? `“${answer}”` : ask.kind === "authorize" ? (answer === "done" ? "Authorized" : "Refused") : (SAID[answer] ?? `“${answer}”`);
  return (
    <p className="prompt-state selectable">
      {p.by === me ? `You answered: ${said}` : `${p.by} answered: ${said}`}
      {action?.state === "other" && ". Your answer was not used: this one came first."}
    </p>
  );
}

export function PromptCard({ p }: { p: SessionPrompt }) {
  const action = useApp((s) => s.actions[p.prompt]);
  // kept for the tab, as a message is: the card may move while the person writes
  const [text, setState] = useState(() => draft.get(`prompt/${p.prompt}`));
  const setText = (t: string) => {
    setState(t);
    draft.set(`prompt/${p.prompt}`, t);
  };
  useEffect(() => {
    if (p.status !== "pending") draft.set(`prompt/${p.prompt}`, "");
  }, [p.prompt, p.status]);
  const id = useId();
  // the question has a shortened input; the conversation has all of it
  const call = useApp((s) => callOf(s, p));
  const ask = readPrompt(p.question);
  const answer = (a: string) => void core.respond(p.session, p.prompt, a);
  const busy = action !== undefined && ["sending", "taken", "done", "other", "unconfirmed", "unknown", "withdrawn"].includes(action.state);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim() && !busy) answer(text.trim());
  };

  // the question may have a step's reason shortened; the call has all of it
  const why = (asked: string, i: number) => {
    const said = (call?.input.steps as { why?: unknown }[] | undefined)?.[i]?.why;
    return typeof said === "string" ? said : shortened(asked) ? "(reason too long to show here; see the conversation)" : asked;
  };

  const title =
    ask.kind === "approval" ? permission(ask.tool) : ask.kind === "plan" ? "Approve this plan?" : ask.kind === "authorize" ? `Connect ${ask.service}?` : null;

  return (
    <section className="prompt" aria-labelledby={`${id}-t`}>
      <div id={`${id}-t`} className={title ? "prompt-title" : "prompt-question selectable"}>
        {title ?? (ask as { text: string }).text}
      </div>
      {ask.kind === "approval" && <ToolInput ask={ask} call={call} />}
      {ask.kind === "plan" && (
        <ol className="prompt-steps selectable">
          {ask.steps.map((s, i) => (
            <li key={i}>
              {imperative(s.tool)}
              {why(s.why, i) && <span className="secondary">: {why(s.why, i)}</span>}
            </li>
          ))}
        </ol>
      )}
      {ask.kind === "authorize" && <p className="prompt-text">It opens {ask.host} in your browser. Give access there, then come back.</p>}

      {p.status !== "pending" ? (
        <Settled p={p} ask={ask} action={action} />
      ) : (
        <>
          {ask.kind === "approval" && (
            <div className="prompt-actions">
              <Button variant="prominent" disabled={busy} onClick={() => answer("yes")}>
                Allow once
              </Button>
              <Button disabled={busy} onClick={() => answer("no")}>
                Don't allow
              </Button>
            </div>
          )}
          {ask.kind === "authorize" && (
            <div className="prompt-actions">
              {ask.url ? (
                <ExternalLink href={ask.url} className="btn btn-prominent">
                  Open {ask.host}
                </ExternalLink>
              ) : (
                <span className="prompt-bad">The address is not one that can be opened safely: {ask.host}</span>
              )}
              <Button disabled={busy || !ask.url} onClick={() => answer("done")}>
                I gave access
              </Button>
              <Button disabled={busy} onClick={() => answer("no")}>
                Refuse
              </Button>
            </div>
          )}
          {(ask.kind === "question" || ask.kind === "plan") && (
            <form onSubmit={submit} className="prompt-form">
              <label className={ask.kind === "plan" ? "meta" : "visually-hidden"} htmlFor={`${id}-a`}>
                {ask.kind === "plan" ? "Or say what to change" : "Your answer"}
              </label>
              <TextArea
                id={`${id}-a`}
                className="prompt-answer"
                rows={1}
                value={text}
                disabled={busy}
                placeholder={ask.kind === "plan" ? "Change step 2 to…" : "Your answer"}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) submit(e);
                }}
              />
              <div className="prompt-actions">
                {ask.kind === "plan" && (
                  <Button variant="prominent" disabled={busy || text.trim() !== ""} onClick={() => answer("yes")}>
                    Approve
                  </Button>
                )}
                <Button type="submit" variant={ask.kind === "plan" ? "push" : "prominent"} disabled={busy || !text.trim()}>
                  {ask.kind === "plan" ? "Ask for changes" : "Answer"}
                </Button>
                {ask.kind === "plan" && (
                  <Button disabled={busy} onClick={() => answer("no")}>
                    Don't approve
                  </Button>
                )}
              </div>
            </form>
          )}
          <ActionState p={p} action={action} />
        </>
      )}
    </section>
  );
}

function ActionState({ p, action }: { p: SessionPrompt; action: PromptAction | undefined }) {
  if (!action) return null;
  const again = (label: string) => (
    <Button small onClick={() => void core.respondAgain(p.session, p.prompt)}>
      {label}
    </Button>
  );
  switch (action.state) {
    case "sending":
    case "taken":
      return <p className="prompt-state">Sending your answer…</p>;
    case "unconfirmed":
      return <p className="prompt-state">No confirmation yet. Your answer may have arrived. {again("Send it again")}</p>;
    case "unknown":
      return <p className="prompt-state">The system was restored while you answered; the question is open again as far as is known. {again("Answer again")}</p>;
    case "refused":
      return (
        <p className="prompt-state prompt-bad" role="alert">
          {action.error}
        </p>
      );
    default:
      return null;
  }
}
