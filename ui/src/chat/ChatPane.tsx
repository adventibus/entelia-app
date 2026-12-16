// A conversation: its committed history, what is being written now (not saved until the committed answer
// replaces it), the person's messages on their way, and the questions that wait for them.
import { Fragment, memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ControlElsewhere } from "../api/session-client";
import type { AgentAnswer, Outcome, TranscriptEvent } from "../api/types";
import { Button } from "../components/Button";
import { Confirm } from "../components/Confirm";
import { Markdown } from "../components/Markdown";
import { Menu } from "../components/Menu";
import { PopUpButton } from "../components/PopUpButton";
import { EffectCard } from "../interaction/EffectCard";
import { PromptCard } from "../interaction/PromptCard";
import { callOf } from "../lib/prompts";
import { formatRoute, go } from "../lib/route";
import type { Segment } from "../lib/stream-text";
import { endNote } from "../lib/tools";
import { Page } from "../shell/Page";
import { core } from "../store/core";
import { open, unanswered, useApp, working, type Conversation, type Send, type State } from "../store/state";
import { message } from "../store/words";
import { Composer } from "./Composer";
import { Cut } from "./Cut";
import { ToolRow } from "./ToolRow";

const UserText = memo(function UserText({ text }: { text: string }) {
  return (
    <div className="said selectable">
      <span className="visually-hidden">You: </span>
      {text}
    </div>
  );
});

const Answer = memo(function Answer({ text }: { text: string }) {
  const note = endNote(text);
  return note ? <p className="note">{note}</p> : text ? <Markdown text={text} /> : <p className="note">The agent ended its turn without an answer.</p>;
});

/** The answer as the request has it, until the transcript brings the whole one. */
function Given({ out }: { out: Outcome | undefined }) {
  if (!out) return null;
  if (!("ok" in out))
    return (
      <p className="note unsure" role="note">
        The agent answered, but the answer was too large to give back. What it did may have taken effect. Look in this conversation and your files before you ask for it again.
      </p>
    );
  const answer = out.ok as AgentAnswer | null;
  return (
    <>
      <Answer text={String(answer?.text ?? "")} />
      <Cut of={answer} />
    </>
  );
}

const STATEMENT = /^\[Statement by (.+?) about the uncertain call .*: (it happened|it did not happen)(, and can no longer happen)?\.\]$/;

/** A person's word on an uncertain action, as the transcript has it (entelia_agent.harness.resolution_note). */
function Told({ text }: { text: string }) {
  const me = useApp((s) => s.me?.principal);
  const [first = "", ...rest] = text.split("\n");
  const m = STATEMENT.exec(first);
  if (!m) return <p className="note selectable">{text}</p>;
  const said = rest.slice(0, -1).join("\n").replace(/^Evidence: /, "Looked at: ");
  return (
    <div className="note selectable">
      <p>
        {m[1] === me ? "You" : m[1]} said of the uncertain action: {m[2]}. It was not repeated.
      </p>
      {said && <p className="told">{said}</p>}
    </div>
  );
}

function OnItsWay({ c, s, queued }: { c: Conversation; s: Send; queued: boolean }) {
  const again = (label: string) => (
    <Button small onClick={() => void core.sendAgain(c.key, s.label)}>
      {label}
    </Button>
  );
  const remove = (
    <Button small onClick={() => core.dismiss(c.key, s.label)}>
      Remove
    </Button>
  );
  const state = {
    sending: <span>Sending…</span>,
    taken: queued ? <span>Waiting for the agent</span> : null,
    answered: null,
    refused: (
      <>
        <span className="bad">Not sent. {s.error}</span> {again("Send again")} {remove}
      </>
    ),
    unconfirmed: (
      <>
        <span>No confirmation yet: it may have arrived. Sending it again cannot make it count twice.</span> {again("Send again")}
      </>
    ),
    missing: (
      <>
        <span className="bad">It did not arrive.</span> {again("Send again")} {remove}
      </>
    ),
    unknown: (
      <>
        <span className="unsure">
          Unknown: the system was restored after this was sent, and it may or may not have been carried out. Sending it again may repeat what it did.
        </span>{" "}
        {again("Send again anyway")} {remove}
      </>
    ),
  }[s.state];
  return (
    <div className="turn">
      <UserText text={s.text} />
      {state && (
        <div className="sent-state" role={s.state === "refused" || s.state === "unknown" ? "alert" : "status"}>
          {state}
        </div>
      )}
      {s.state === "answered" && <Given out={s.result} />}
    </div>
  );
}

/** The turns of the transcript: a message with everything up to the next one. */
export function turnsOf(events: TranscriptEvent[]): TranscriptEvent[][] {
  const out: TranscriptEvent[][] = [];
  for (const e of events) {
    if (e.kind === "user" || out.length === 0) out.push([e]);
    else out.at(-1)!.push(e);
  }
  return out;
}

const Turn = memo(function Turn({ id, events, send, waitingFor }: { id: string; events: TranscriptEvent[]; send: Send | undefined; waitingFor: string }) {
  const results = new Map(events.flatMap((e) => (e.kind === "result" ? [[e.cid, e.content] as const] : [])));
  const answered = events.some((e) => e.kind === "answer");
  const waiting = waitingFor.split(" ");
  return (
    <div className="turn">
      {events.map((e) => {
        switch (e.kind) {
          case "user":
            return <UserText key={e.seq} text={e.text} />;
          case "assistant":
            return (
              <div key={e.seq} className="step">
                {e.text && <Markdown text={e.text} />}
                {e.calls.length > 0 && (
                  <div className="tools">
                    {e.calls.map((c) => (
                      <ToolRow key={c.id} call={c} content={results.has(c.id) ? results.get(c.id) : answered ? { refused: "stopped" } : undefined} waiting={waiting.includes(c.id)} />
                    ))}
                  </div>
                )}
              </div>
            );
          case "answer":
            return <Answer key={e.seq} text={e.text} />;
          case "resolution":
            return <Told key={e.seq} text={e.text} />;
          default:
            return null;
        }
      })}
      {!answered && send?.state === "answered" && <Given out={send.result} />}
      {send && send.state === "unknown" && (
        <div className="sent-state" role="alert">
          <span className="unsure">Unknown: the system was restored after this was sent. What is shown here was done; whether more was is not known. Sending it again may repeat it.</span>{" "}
          <Button small onClick={() => void core.sendAgain(id, send.label)}>
            Send again anyway
          </Button>{" "}
          <Button small onClick={() => core.dismiss(id, send.label)}>
            Leave it
          </Button>
        </div>
      )}
    </div>
  );
});

/** What is being written and not yet in the transcript: in its last turn, or (`next`) in a turn whose
 * message is not archived yet. */
function unsaved(state: State, c: Conversation): { segments: Segment[]; next: boolean } {
  const view = state.live[c.key];
  if (!view || view.last === null || !working(c)) return { segments: [], next: false };
  const at = c.events.findLastIndex((e) => e.kind === "user");
  if (at >= 0 && view.last < c.events[at]!.seq) return { segments: [], next: false };
  const next = at < 0 || view.last > c.events[at]!.seq;
  const committed = next ? 0 : c.events.slice(at + 1).filter((e) => e.kind === "assistant").length;
  return { segments: view.turns.get(view.last)!.slice(committed).filter((s) => s.text), next };
}

function NotSaved({ segments }: { segments: Segment[] }) {
  if (!segments.length) return null;
  return (
    <div className="unsaved">
      {segments.map((s, i) => (
        <div key={i}>
          {s.gap && <p className="meta">Some of this was missed. The saved answer will have all of it.</p>}
          <Markdown text={s.text} />
        </div>
      ))}
      <p className="unsaved-note">Being written, not saved yet</p>
    </div>
  );
}

function Scroller({ children, follow, resetKey }: { children: React.ReactNode; follow: unknown; resetKey: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [away, setAway] = useState(false);
  useLayoutEffect(() => {
    stick.current = true;
    setAway(false);
  }, [resetKey]);
  const down = () => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  };
  useLayoutEffect(() => {
    if (stick.current) down();
  }, [follow, resetKey]);
  useEffect(() => {
    const el = ref.current?.firstElementChild;
    if (!el || typeof ResizeObserver === "undefined") return;
    const o = new ResizeObserver(() => stick.current && down());
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return (
    <div className="scroll-wrap">
      <div
        className="scroll"
        ref={ref}
        tabIndex={0}
        role="log"
        aria-label="Conversation"
        aria-live="off"
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
          setAway(!stick.current);
        }}
      >
        <div>{children}</div>
      </div>
      {away && (
        <Button
          small
          className="to-end"
          onClick={() => {
            stick.current = true;
            down();
          }}
        >
          Latest
        </Button>
      )}
    </div>
  );
}

export function ChatPane({ id }: { id: string }) {
  const state = useApp();
  const c = state.conversations[id];
  const [confirm, setConfirm] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const ready = state.session !== null || c !== undefined;
  useEffect(() => {
    setConfirm(false);
    setNote(null);
    if (ready) void core.openConversation(id);
  }, [id, ready]);

  if (!c)
    return (
      <Page title="Conversation">
        <div className="column">
          <p className="empty">Looking for this conversation…</p>
        </div>
      </Page>
    );

  const busy = working(c);
  const canSend = open(state, c);
  const turns = turnsOf(c.events);
  const mine = state.prompts.filter((p) => p.status === "pending" && p.session === c.session && c.id !== null && p.conversation === c.id);
  const effects = state.effects.filter((e) => e.session === c.session && c.id !== null && e.conversation === c.id);
  const waitingFor = mine.map((p) => callOf(c.events, p)).join(" ");
  const unplacedSends = c.sends.filter((s) => s.seq === undefined);
  const inTurn = unanswered(c);
  const live = unsaved(state, c);
  // an answer that has come is shown as the message's; its stream is done
  const segments = (live.next ? unplacedSends.at(0)?.state : c.sends.find((x) => x.seq !== undefined && x.seq === turns.at(-1)?.[0]?.seq)?.state) === "answered" ? [] : live.segments;
  const act = (f: () => Promise<string | void>) => {
    setNote(null);
    f().then((t) => t && setNote(t), (e) => !(e instanceof ControlElsewhere) && setNote(message(e))); // the banner asks about that one
  };

  return (
    <Page
      title={c.title ?? (c.load === "yes" ? "Empty conversation" : "Conversation")}
      actions={
        canSend && (
          <Menu
            label="Conversation actions"
            entries={[
              {
                label: "Look for new tools and skills",
                disabled: busy,
                onSelect: () =>
                  act(async () => {
                    const r = await core.rediscover(c.key);
                    return `The agent now has ${r.tools} tools and ${r.skills} ${r.skills === 1 ? "skill" : "skills"}.`;
                  }),
              },
              { label: "End this conversation", danger: true, onSelect: () => setConfirm(true) },
            ]}
          />
        )
      }
    >
      {confirm && (
        <Confirm
          text="End this conversation? Its history stays, but no more can be sent to it."
          action="End conversation"
          onConfirm={() => core.closeConversation(c.key)}
          onClose={() => setConfirm(false)}
        />
      )}
      {note && (
        <div className="strip" role="status">
          <span>{note}</span>
          <Button small onClick={() => setNote(null)}>
            Dismiss
          </Button>
        </div>
      )}
      {c.tips.length > 1 && (
        <div className="strip">
          <span>The system was restored, and this conversation went on from an earlier point. It has {c.tips.length} endings.</span>
          <PopUpButton
            label="Which ending to show"
            value={c.head ?? ""}
            options={c.tips.map((t, i) => ({ value: t.digest, label: `Ending ${i + 1} (${t.seq + 1} entries)` }))}
            onChange={(h) => core.choose(c.key, h)}
          />
        </div>
      )}
      <Scroller follow={state} resetKey={id}>
        <div className="column chat">
          {c.load === "loading" && c.events.length === 0 && (
            <p className="empty" role="status">
              {state.local?.state === "error"
                ? "This conversation can be read once the trouble above is repaired."
                : `Reading the conversation${c.progress ? ` (${c.progress.done} of ${c.progress.total})` : ""}…`}
            </p>
          )}
          {c.load === "error" && (
            <div className="empty" role="alert">
              <p>The conversation could not be read. {c.error}</p>
              <Button onClick={() => void core.openConversation(id)}>Read again</Button>
            </div>
          )}
          {!c.complete && c.load === "yes" && <p className="note">The beginning of this conversation is missing from the archive, or was changed there.</p>}
          {turns.map((t, i) => (
            <Turn
              key={t[0]!.seq}
              id={c.key}
              events={t}
              send={c.sends.find((s) => s.seq !== undefined && s.seq === t[0]!.seq)}
              waitingFor={i === turns.length - 1 ? waitingFor : ""}
            />
          ))}
          {!live.next && <NotSaved segments={segments} />}
          {unplacedSends.map((s, i) => (
            <Fragment key={s.label}>
              <OnItsWay c={c} s={s} queued={live.next ? i > 0 : inTurn || i > 0} />
              {live.next && i === 0 && <NotSaved segments={segments} />}
            </Fragment>
          ))}
          {live.next && unplacedSends.length === 0 && <NotSaved segments={segments} />}
          {busy && mine.length === 0 && state.modelError && (
            <div className="unsure-box" role="alert">
              <p>The model does not answer: {state.modelError}</p>
              <p>
                This conversation waits, and goes on by itself once the model answers. <a href={formatRoute({ pane: "settings" })}>Check the model in Settings</a>
              </p>
            </div>
          )}
          {busy && mine.length === 0 && !state.modelError && (c.stopping || segments.length === 0) && <p className="working" role="status">{c.stopping ? "Stopping…" : "Working"}</p>}
          {effects.map((e) => (
            <EffectCard key={e.call_id} e={e} />
          ))}
          {mine.map((p) => (
            <PromptCard key={p.prompt} p={p} />
          ))}
        </div>
      </Scroller>
      <div className="dock">
        {canSend ? (
          <Composer
            id={c.key}
            autoFocus
            placeholder={busy ? "Add a follow-up" : "Write a message"}
            onSend={(text) => {
              void core.send(c.key, text);
              return Promise.resolve();
            }}
            {...(busy ? { onStop: () => act(() => core.stopTurn(c.key)), stopping: c.stopping } : {})}
          />
        ) : (
          <div className="ended">
            <span>{c.closed ? "This conversation has ended." : "The session of this conversation has ended."} You can read it here.</span>
            <Button onClick={() => go({ pane: "new" })}>New conversation</Button>
          </div>
        )}
      </div>
    </Page>
  );
}
