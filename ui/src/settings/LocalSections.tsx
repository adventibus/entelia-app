// This installation's model, MCP servers and Sandbox. Saving restarts the Workers: work resumes after it.
import { useEffect, useId, useState } from "react";
import { Button } from "../components/Button";
import { Confirm } from "../components/Confirm";
import { FormRow, TextArea, TextField } from "../components/Field";
import { PopUpButton } from "../components/PopUpButton";
import { core } from "../store/core";
import { message } from "../store/words";
import { envOf, line, words, type LocalSettings, type McpServer } from "./local";
import { ModelForm, putLocal } from "./ModelForm";
import { Section } from "./Section";

export function LocalSections() {
  const [s, setS] = useState<LocalSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const load = () =>
    core.http!.call<LocalSettings>("GET", "/local/settings").then(
      (a) => (a.status === 200 ? setS(a.body) : setError("The settings could not be read.")),
      (e) => setError(message(e)),
    );
  useEffect(() => void load(), []);
  if (error) return <p className="empty" role="alert">{error}</p>;
  if (!s) return <p className="empty">Reading the settings…</p>;
  const saved = async (what: string) => {
    setNote(null);
    await load();
    await core.followRestart();
    setNote(`${what} saved. The agent uses it now.`);
  };
  return (
    <>
      {note && <p className="hint" role="status">{note}</p>}
      <Section title="Model">
        <ModelForm current={s.model} submit="Save model" onSaved={() => void saved("Model")} />
      </Section>
      <Servers servers={s.mcp_servers ?? {}} onSaved={() => void saved("Tool servers")} />
      <Sandbox driver={s.sandbox?.driver} onSaved={() => void saved("Sandbox")} />
    </>
  );
}

function Servers({ servers, onSaved }: { servers: Record<string, McpServer>; onSaved: () => void }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const names = Object.keys(servers).sort();
  return (
    <Section title="Tool servers (MCP)" text="Programs on this machine that give the agent more tools. They run with your own rights: add only those you trust.">
      {names.length > 0 && (
        <ul className="rows" aria-label="Tool servers">
          {names.map((n) => (
            <li key={n}>
              {asking === n ? (
                <Confirm
                  text={`Remove ${n}? The agent loses its tools.`}
                  action="Remove"
                  onClose={() => setAsking(null)}
                  onConfirm={async () => {
                    const { [n]: _, ...rest } = servers;
                    await putLocal({ mcp_servers: rest });
                    onSaved();
                  }}
                />
              ) : (
                <div className="row">
                  <span className="row-name">{n}</span>
                  <span className="row-text mono ellipsis selectable">{line(servers[n]!.command ?? [])}</span>
                  <Button small onClick={() => setEditing(n)}>
                    Edit
                  </Button>
                  <Button small onClick={() => setAsking(n)}>
                    Remove
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing === null ? (
        <Button onClick={() => setEditing("")}>Add server</Button>
      ) : (
        <ServerForm
          key={editing}
          name={editing}
          server={servers[editing]}
          onClose={() => setEditing(null)}
          onSave={async (name, server) => {
            const { [editing]: _, ...rest } = servers;
            await putLocal({ mcp_servers: { ...rest, [name]: server } });
            setEditing(null);
            onSaved();
          }}
        />
      )}
    </Section>
  );
}

function ServerForm({ name: was, server, onSave, onClose }: { name: string; server: McpServer | undefined; onSave: (name: string, s: McpServer) => Promise<void>; onClose: () => void }) {
  const [name, setName] = useState(was);
  const [command, setCommand] = useState(line(server?.command ?? []));
  const [env, setEnv] = useState(Object.entries(server?.env ?? {}).map(([k, v]) => `${k}=${v}`).join("\n"));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = useId();
  const save = async () => {
    const argv = words(command);
    const vars = envOf(env);
    if (!/^[A-Za-z0-9-]{1,32}$/.test(name)) return setError("The name can have letters, digits and - only.");
    if (!argv.length) return setError("Enter the command that starts the server.");
    if (!vars) return setError("Write one variable a line, as NAME=value.");
    setBusy(true);
    setError(null);
    try {
      await onSave(name, { command: argv, ...(Object.keys(vars).length ? { env: vars } : {}) });
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  };
  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <FormRow label="Name" htmlFor={`${id}-n`}>
        <TextField id={`${id}-n`} value={name} autoFocus onChange={(e) => setName(e.target.value)} />
      </FormRow>
      <FormRow label="Command" htmlFor={`${id}-c`}>
        <TextField id={`${id}-c`} className="mono" value={command} placeholder="/usr/bin/my-server --stdio" onChange={(e) => setCommand(e.target.value)} />
      </FormRow>
      <FormRow label="Environment" htmlFor={`${id}-e`} hint="One NAME=value a line. These are shown here and kept as they are: do not put a password in them.">
        <TextArea id={`${id}-e`} rows={2} value={env} onChange={(e) => setEnv(e.target.value)} />
      </FormRow>
      {error && (
        <p className="bad form-error" role="alert">
          {error}
        </p>
      )}
      <div className="form-actions">
        <Button disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" variant="prominent" disabled={busy}>
          Save server
        </Button>
      </div>
    </form>
  );
}

const SANDBOXES = [
  { value: "bwrap", label: "Isolated (bubblewrap)", hint: "Commands see only your Entelia files." },
  { value: "container", label: "Isolated (container)", hint: "Commands run in a container. A container engine must be installed." },
  { value: "process", label: "Not isolated", hint: "Commands run as you, and can read and change everything you can." },
];

function Sandbox({ driver, onSaved }: { driver: string | undefined; onSaved: () => void }) {
  const [value, setValue] = useState(driver ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const chosen = SANDBOXES.find((x) => x.value === value);
  return (
    <Section title="Commands" text="Where the commands that the agent runs are kept.">
      <FormRow label="Sandbox" hint={<span className={value === "process" ? "unsure" : undefined}>{chosen?.hint ?? "The installation chooses."}</span>}>
        <PopUpButton label="Sandbox" value={value} options={SANDBOXES} onChange={setValue} />
      </FormRow>
      {error && <p className="bad form-error" role="alert">{error}</p>}
      <div className="form-actions">
        <Button
          variant="prominent"
          disabled={busy || value === (driver ?? "")}
          onClick={() => {
            setBusy(true);
            setError(null);
            putLocal({ sandbox: { driver: value } })
              .then(onSaved, (e) => setError(message(e)))
              .finally(() => setBusy(false));
          }}
        >
          Save sandbox
        </Button>
      </div>
    </Section>
  );
}
