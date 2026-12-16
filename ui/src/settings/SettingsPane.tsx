import { useEffect, useState } from "react";
import type { LaneView } from "../api/types";
import { Button } from "../components/Button";
import { Confirm } from "../components/Confirm";
import { FormRow, TextField } from "../components/Field";
import { printExact } from "../lib/exact";
import { Page } from "../shell/Page";
import { core, FileError } from "../store/core";
import { useApp, working } from "../store/state";
import { message } from "../store/words";
import { bad, LIMITS, parse, SETTINGS_MAX, withLimits, type Doc } from "./limits";
import { LocalSections } from "./LocalSections";
import { Section } from "./Section";

export function SettingsPane() {
  const config = useApp((s) => s.config);
  return (
    <Page title="Settings">
      <div className="pane-scroll">
        <div className="column">
          {config?.settings && <LocalSections />}
          <AgentLimits />
          <SessionSection />
          <Account />
        </div>
      </div>
    </Page>
  );
}

function AgentLimits() {
  const path = `${useApp((s) => s.me!).home}/settings.json`;
  const [doc, setDoc] = useState<Doc | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [state, setState] = useState<{ text: string; bad?: boolean } | null>(null);
  const [unreadable, setUnreadable] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    setState(null);
    let d: Doc | null = {};
    try {
      d = parse(await core.readText(path));
    } catch (e) {
      if (!(e instanceof FileError && e.code === "not_found")) return setState({ text: message(e), bad: true });
    }
    setUnreadable(d === null);
    setDoc(d ?? {});
    const limits = (d?.limits ?? {}) as Record<string, unknown>;
    setValues(Object.fromEntries(LIMITS.flatMap((l) => (typeof limits[l.key] === "number" ? [[l.key, String(limits[l.key])]] : []))));
  };
  const full = useApp((s) => s.lanesFull !== null);
  useEffect(() => {
    if (!doc) void load(); // again once there is room to read it
  }, [path, full]); // eslint-disable-line
  const wrong = LIMITS.some((l) => bad(values[l.key] ?? ""));
  const save = async () => {
    if (!doc || wrong) return;
    const next = withLimits(doc, values);
    const text = `${printExact(next, 2)}\n`;
    if (text.length > SETTINGS_MAX) return setState({ text: `The settings file would be longer than the ${SETTINGS_MAX} characters the agent reads.`, bad: true });
    setBusy(true);
    try {
      await core.file("write", path, { text });
      setDoc(next);
      setUnreadable(false);
      setState({ text: "Saved. New conversations use it." });
    } catch (e) {
      setState({ text: message(e), bad: true });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section title="Agent limits" text="How much the agent does before it stops or asks. They count for conversations you start after saving.">
      {unreadable && <p className="unsure">Your settings file could not be understood, so the agent uses its defaults. Saving replaces the file.</p>}
      {!doc && !state && <p className="empty">Reading your settings…</p>}
      {doc && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          {LIMITS.map((l) => (
            <FormRow key={l.key} label={l.label} htmlFor={`l-${l.key}`} hint={bad(values[l.key] ?? "") ? <span className="bad">Enter a whole number.</span> : l.hint}>
              <TextField
                id={`l-${l.key}`}
                className="num short"
                inputMode="numeric"
                value={values[l.key] ?? ""}
                placeholder={String(l.default)}
                aria-invalid={bad(values[l.key] ?? "")}
                onChange={(e) => {
                  setState(null);
                  setValues({ ...values, [l.key]: e.target.value });
                }}
              />
            </FormRow>
          ))}
          <div className="form-actions">
            <Button disabled={busy || !Object.values(values).some((v) => v !== "")} onClick={() => setValues({})}>
              Use the defaults
            </Button>
            <Button type="submit" variant="prominent" disabled={busy || wrong}>
              Save limits
            </Button>
          </div>
        </form>
      )}
      {state && (
        <p className={state.bad ? "bad" : undefined} role={state.bad ? "alert" : "status"}>
          {state.text}
        </p>
      )}
    </Section>
  );
}

function SessionSection() {
  const session = useApp((s) => s.session);
  const conversations = useApp((s) => s.conversations);
  const [asking, setAsking] = useState(false);
  const [places, setPlaces] = useState<LaneView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = Object.values(conversations).filter((c) => c.session === session && working(c)).length;
  const show = async () => {
    setError(null);
    try {
      setPlaces((await core.lanes(session!)).filter((l) => l.open));
    } catch (e) {
      setError(message(e));
    }
  };
  const full = useApp((s) => s.lanesFull !== null);
  useEffect(() => {
    if (full && session) void show();
  }, [full, session]); // eslint-disable-line
  return (
    <Section title="Session" text="Your conversations run in one session, also from other devices. Ending it closes them all; their history and your files stay, and a new session starts.">
      {asking ? (
        <Confirm
          text={busy ? `End the session? ${busy === 1 ? "One conversation is" : `${busy} conversations are`} still at work and will be stopped.` : "End the session? Its conversations can be read afterwards, not continued."}
          action="End session"
          onClose={() => setAsking(false)}
          onConfirm={() => core.endSession(session!)}
        />
      ) : (
        <div className="button-row">
          <Button disabled={!session} onClick={() => setAsking(true)}>
            End session…
          </Button>
          <Button disabled={!session} onClick={() => void show()}>
            Show devices and tabs
          </Button>
        </div>
      )}
      {error && <p className="bad" role="alert">{error}</p>}
      {places && <Places lanes={places} onClosed={show} />}
    </Section>
  );
}

/** The places (lanes) clients hold in the session: at most 16 for work. */
export function Places({ lanes, onClosed }: { lanes: LaneView[]; onClosed: () => Promise<void> }) {
  const [mine, setMine] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const session = useApp((s) => s.session);
  useEffect(() => {
    if (session) void core.client(session).then((c) => setMine(new Set(c.held())));
  }, [session, lanes]);
  const others = lanes.filter((l) => !mine.has(l.lane));
  return (
    <div className="places">
      <p className="section-text">
        {others.length
          ? "Other devices and tabs hold these places in the session. Close one that you no longer use: what it sent still runs, but it cannot send more."
          : "Only this tab uses the session."}
      </p>
      {others.length > 0 && (
        <ul className="rows" aria-label="Other devices and tabs">
          {others.map((l) => (
            <li key={l.lane} className="row">
              <span className="row-name">{l.kind === "control" ? "Answers and Stop" : "Messages and files"}</span>
              <span className="row-text num">
                {l.next - l.from} sent, {l.next - l.low} unread
              </span>
              <Button small onClick={() => void core.closeLane(session!, l.lane).then(onClosed, (e) => setError(message(e)))}>
                Close
              </Button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="bad" role="alert">{error}</p>}
    </div>
  );
}

function Account() {
  const name = useApp((s) => s.name);
  const kind = useApp((s) => s.config?.auth.kind);
  return (
    <Section title="Account" text={name ? `You are signed in as ${name}.` : "You are signed in with the access token of this installation."}>
      <Button onClick={() => core.signOut()}>Sign out</Button>
      {kind === "token" && <p className="section-text">To come back, open the app again from its window or link.</p>}
    </Section>
  );
}
