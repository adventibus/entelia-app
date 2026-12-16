// What waits for the person, and their answer. Its kind decides how it looks (lib/prompts.ts). What the
// model wrote (a question, a plan's reasons) is set apart from what the app says.
import { useEffect, useId, useState, type FormEvent } from "react";
import { Button } from "../components/Button";
import { TextArea } from "../components/Field";
import { Icon } from "../components/Icon";
import { ExternalLink } from "../components/Markdown";
import { draft } from "../lib/drafts";
import { printExact } from "../lib/exact";
import { readPrompt, type Ask } from "../lib/prompts";
import { formatRoute } from "../lib/route";
import { command, imperative, permission, plain } from "../lib/tools";
import { core } from "../store/core";
import { useApp, type PromptAction, type SessionPrompt } from "../store/state";

const shown = (v: unknown): string => plain(typeof v === "string" ? v : printExact(v, 2));

function ToolInput({ ask, p }: { ask: Extract<Ask, { kind: "approve" }>; p: SessionPrompt }) {
  const fields = typeof ask.input === "object" && ask.input !== null && !Array.isArray(ask.input) ? { ...(ask.input as Record<string, unknown>) } : null;
  let main = fields ? "" : shown(ask.input);
  // the command or the path first; the others by their names
  if (fields && Array.isArray(fields.argv) && fields.argv.length) {
    main = plain(command(fields.argv));
    delete fields.argv;
  } else if (fields && typeof fields.path === "string") {
    main = plain(fields.path);
    delete fields.path;
  }
  return (
    <div className="prompt-input selectable">
      {main && <pre tabIndex={0}>{main}</pre>}
      {Object.entries(fields ?? {}).map(([k, v]) => (
        <div key={k} className="prompt-field">
          <span className="meta">{k === "text" ? "Content" : plain(k)}</span>
          <pre tabIndex={0}>{shown(v)}</pre>
        </div>
      ))}
      {ask.cut && (
        <div className="unsure-box" role="note">
          <p>You do not see all of it: a part was too long to show here and was left out.</p>
          {p.conversation !== null && (
            <p>
              The whole of it is in <a href={formatRoute({ pane: "chat", key: `${p.session}/${p.conversation}` })}>its conversation</a>: open the step that waits for you.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function Plan({ steps }: { steps: { tool: string; reason: string }[] }) {
  return (
    <>
      <ol className="prompt-steps selectable">
        {steps.map((s, i) => (
          <li key={i}>
            {imperative(plain(s.tool))} <code className="meta">{plain(s.tool)}</code>
            {s.reason && <div className="secondary">{plain(s.reason)}</div>}
          </li>
        ))}
      </ol>
      <p className="prompt-text">
        If you approve, the agent may use these tools, with any input and as often as it needs, without asking you again until it has answered your message. The reasons are the agent's own words.
      </p>
    </>
  );
}

const SAID: Record<string, string> = { yes: "Allowed", no: "Not allowed" };

function Settled({ p, ask, action }: { p: SessionPrompt; ask: Ask; action: PromptAction | undefined }) {
  const me = useApp((s) => s.me?.principal);
  if (p.status === "withdrawn") return <p className="prompt-state">No longer asked: the work it was for has stopped.{action && " Your answer was not used."}</p>;
  if (p.status === "uncertain") return <p className="prompt-state unsure">No longer asked. How it ended is not known{action ? ", and whether your answer was used" : ""}.</p>;
  // settled, but what was answered and by whom is not for this person to see
  if (p.by === undefined) return <p className="prompt-state">Already answered.{action && action.state !== "done" && " Your answer was not used."}</p>;
  const answer = typeof p.answer === "string" ? p.answer : printExact(p.answer);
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
  const ask = readPrompt(p);
  const answer = (a: string) => void core.respond(p.session, p.prompt, a);
  const busy = action !== undefined && ["sending", "taken", "done", "other", "unconfirmed", "unknown", "withdrawn"].includes(action.state);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim() && !busy) answer(text.trim());
  };

  const title = { approve: () => permission((ask as { tool: string }).tool), plan: () => "Approve this plan?", authorize: () => `Connect ${(ask as { service: string }).service}?`, question: () => "The agent asks you" }[ask.kind]();

  return (
    <section className={ask.kind === "question" ? "prompt" : "prompt prompt-grant"} data-kind={ask.kind} aria-labelledby={`${id}-t`}>
      <div id={`${id}-t`} className={ask.kind === "question" ? "prompt-asks" : "prompt-title"}>
        {ask.kind !== "question" && <Icon name={ask.kind === "authorize" ? "external" : "warning"} />}
        {title}
      </div>
      {ask.kind === "question" && <blockquote className="prompt-question selectable">{plain(ask.text)}</blockquote>}
      {ask.kind === "approve" && <ToolInput ask={ask} p={p} />}
      {ask.kind === "plan" && <Plan steps={ask.steps} />}
      {ask.kind === "authorize" && <p className="prompt-text">It opens {ask.host} in your browser. Check that this is where you sign in to {ask.service}, give access there, then come back.</p>}

      {p.status !== "pending" ? (
        <Settled p={p} ask={ask} action={action} />
      ) : (
        <>
          {ask.kind === "approve" && (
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
              <label className="meta" htmlFor={`${id}-a`}>
                {ask.kind === "plan" ? "Or say what to change" : "Your answer"}
              </label>
              <TextArea
                id={`${id}-a`}
                className="prompt-answer"
                rows={1}
                value={text}
                disabled={busy}
                placeholder={ask.kind === "plan" ? "Change step 2 to…" : undefined}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) submit(e);
                }}
              />
              {ask.kind === "question" && <p className="meta">The agent reads your answer as words. It gives no permission: what needs one is asked separately.</p>}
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
