// This installation's model, MCP servers and Sandbox. Saving restarts the Workers: work resumes after it.
import { useEffect, useId, useState } from "react";
import { Button } from "../components/Button";
import { Confirm } from "../components/Confirm";
import { FormRow, TextArea, TextField } from "../components/Field";
import { PopUpButton } from "../components/PopUpButton";
import { core } from "../store/core";
import { message } from "../store/words";
import { envOf, errorOf, line, words, type LocalSettings, type McpServer } from "./local";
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
        {errorOf(s.model?.state) ? (
          <p className="found bad selectable" role="alert">
            The model did not answer the last time: {errorOf(s.model!.state)}
          </p>
        ) : (
          s.model?.state && <p className="found">The model answered the last time it was asked.</p>
        )}
        <ModelForm key={s.model?.endpoint} current={s.model} submit="Save model" onSaved={() => void saved("Model")} />
      </Section>
      <Servers servers={s.mcp_servers ?? {}} onSaved={() => void saved("Tool servers")} />
      <Sandbox driver={s.sandbox} there={s.sandboxes ?? {}} onSaved={() => void saved("Sandbox")} />
    </>
  );
}

function Servers({ servers, onSaved }: { servers: Record<string, McpServer>; onSaved: () => void }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const names = Object.keys(servers).sort();
  return (
    <Section title="Tool servers (MCP)" text="Programs on this machine that give the agent more tools. They run with your own rights: add only those you trust. The agent asks you before each use.">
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
                <div className="row row-server">
                  <div className="row-main">
                    <span className="row-name">{n}</span>
                    <span className="row-text mono selectable">{servers[n]!.url ?? line(servers[n]!.command ?? [])}</span>
                    <Found server={servers[n]!} />
                  </div>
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

function Found({ server: { state } }: { server: McpServer }) {
  if (!state) return <span className="row-text">Not used yet.</span>;
  if ("error" in state) return <span className="row-text bad selectable">It did not answer: {state.error}</span>;
  return (
    <span className="row-text">
      {state.tools === 1 ? "1 tool" : `${state.tools} tools`}
      {state.left_out.length > 0 && `. Left out, because the model cannot call such names: ${state.left_out.join(", ")}`}
    </span>
  );
}

const WAYS = [
  { value: "command", label: "A program on this machine" },
  { value: "url", label: "A web address" },
];

function ServerForm({ name: was, server, onSave, onClose }: { name: string; server: McpServer | undefined; onSave: (name: string, s: McpServer & { key?: string }) => Promise<void>; onClose: () => void }) {
  const [name, setName] = useState(was);
  const [way, setWay] = useState(server?.url ? "url" : "command");
  const [command, setCommand] = useState(line(server?.command ?? []));
  const [url, setUrl] = useState(server?.url ?? "");
  const [env, setEnv] = useState(Object.entries(server?.env ?? {}).map(([k, v]) => `${k}=${v}`).join("\n"));
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = useId();
  const argv = words(command);
  const same = Boolean(server?.has_key) && name === was && (way === "url" ? url.trim() === server!.url : JSON.stringify(argv) === JSON.stringify(server!.command));
  const save = async () => {
    const vars = envOf(env);
    if (!/^[a-z0-9][a-z0-9-]{0,19}$/.test(name)) return setError("The name has 1 to 20 small letters, digits or -.");
    if (way === "command" && !argv.length) return setError("Enter the command that starts the server.");
    if (way === "url" && !/^https?:\/\/\S+$/.test(url.trim())) return setError("Enter the address, beginning with http:// or https://.");
    if (!vars) return setError("Write one variable a line, as NAME=value.");
    setBusy(true);
    setError(null);
    try {
      await onSave(name, {
        ...(way === "url" ? { url: url.trim() } : { command: argv, ...(Object.keys(vars).length ? { env: vars } : {}) }),
        ...(key ? { key } : {}),
      });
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
      <FormRow label="Kind">
        <PopUpButton label="Kind" value={way} options={WAYS} onChange={setWay} />
      </FormRow>
      {way === "url" ? (
        <FormRow label="Server address" htmlFor={`${id}-u`}>
          <TextField id={`${id}-u`} type="url" value={url} placeholder="https://tools.example.com/mcp" onChange={(e) => setUrl(e.target.value)} />
        </FormRow>
      ) : (
        <>
          <FormRow label="Command" htmlFor={`${id}-c`}>
            <TextField id={`${id}-c`} className="mono" value={command} placeholder="/usr/bin/my-server --stdio" onChange={(e) => setCommand(e.target.value)} />
          </FormRow>
          <FormRow label="Environment" htmlFor={`${id}-e`} hint="One NAME=value a line. These are shown here: put a secret in Server key instead.">
            <TextArea id={`${id}-e`} rows={2} value={env} onChange={(e) => setEnv(e.target.value)} />
          </FormRow>
        </>
      )}
      <FormRow
        label="Server key"
        htmlFor={`${id}-k`}
        hint={same ? "A key is set. Leave this empty to keep it." : `Only if the server needs one. ${way === "url" ? "It is sent as a bearer token." : "The program gets it as MCP_TOKEN."} It is never shown again.`}
      >
        <TextField id={`${id}-k`} type="password" value={key} placeholder={same ? "Set" : ""} onChange={(e) => setKey(e.target.value)} />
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

const SANDBOXES: Record<string, { label: string; hint: string }> = {
  bwrap: { label: "Isolated (bubblewrap)", hint: "Commands see your Entelia files and nothing else of yours." },
  container: { label: "Isolated (container)", hint: "Commands run in a container and see your Entelia files only." },
  process: { label: "Not isolated", hint: "Nothing holds the agent's commands back: they run as you, and can read, change and delete everything you can. You are still asked before each one." },
  off: { label: "No commands", hint: "The agent cannot run commands." },
};

function Sandbox({ driver, there, onSaved }: { driver: string | undefined; there: Record<string, boolean>; onSaved: () => void }) {
  const [value, setValue] = useState(driver ?? "off");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const options = Object.entries(SANDBOXES).filter(([k]) => there[k] || k === driver);
  const isolated = there.bwrap || there.container;
  return (
    <Section title="Commands" text="Whether the agent may run commands on this machine, and what holds them in. It asks you before each one.">
      <FormRow label="Sandbox" hint={<span className={value === "process" ? "bad" : undefined}>{SANDBOXES[value]?.hint}</span>}>
        <PopUpButton label="Sandbox" value={value} options={options.map(([k, v]) => ({ value: k, label: v.label }))} onChange={setValue} />
      </FormRow>
      {!isolated && <p className="section-text form-error">This machine has no isolation for commands. Install bubblewrap or Docker to have one.</p>}
      {error && <p className="bad form-error" role="alert">{error}</p>}
      <div className="form-actions">
        <Button
          variant={value === "process" ? "destructive" : "prominent"}
          disabled={busy || value === (driver ?? "off")}
          onClick={() => {
            setBusy(true);
            setError(null);
            putLocal({ sandbox: value })
              .then(onSaved, (e) => setError(message(e)))
              .finally(() => setBusy(false));
          }}
        >
          {value === "process" ? "Run commands without isolation" : "Save sandbox"}
        </Button>
      </div>
    </Section>
  );
}
