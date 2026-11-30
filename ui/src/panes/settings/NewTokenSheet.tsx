// New Token…: a name and its scopes (or a worker token). The secret is shown once, after creation.
import { useState } from "react";
import type { SheetComponentProps } from "../../shell/SheetHost";
import { actions } from "../../store/actions";
import { Sheet } from "../../components/Sheet";
import { FormRow, TextField } from "../../components/Field";
import { Switch } from "../../components/Switch";

const SCOPES = [
  { id: "read", label: "Read" },
  { id: "control", label: "Control" },
  { id: "admin", label: "Admin" },
];

export function NewTokenSheet({ instant, open, onClose }: SheetComponentProps) {
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<string[]>(["read"]);
  const [worker, setWorker] = useState(false);
  const [busy, setBusy] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);

  if (secret) {
    return (
      <Sheet open={open} instant={instant} title={`Token ${name} Created`} submitLabel="Done" onSubmit={onClose} onClose={onClose} doneOnly>
        <p className="secondary">Copy it now. entelia keeps only its hash, so it can't show it again.</p>
        <TextField readOnly value={secret} className="mono" aria-label="Token" onFocus={(e) => e.currentTarget.select()} autoFocus />
      </Sheet>
    );
  }

  return (
    <Sheet
      open={open}
      instant={instant}
      title="New Token"
      submitLabel="Create"
      busy={busy}
      canSubmit={Boolean(name.trim()) && (worker || scopes.length > 0)}
      onClose={onClose}
      onSubmit={async () => {
        setBusy(true);
        const created = await actions.addToken(name.trim(), worker ? [] : scopes, worker);
        setBusy(false);
        if (created) setSecret(created.token);
      }}
    >
      <FormRow label="Name:" htmlFor="token-name">
        <TextField id="token-name" value={name} autoFocus onChange={(e) => setName(e.target.value)} />
      </FormRow>
      <FormRow label="Worker token:">
        <label className="switch-row">
          <Switch label="Worker token" checked={worker} onChange={setWorker} />
          For a worker that registers agents and effects
        </label>
      </FormRow>
      {!worker && (
        <FormRow label="Scopes:">
          {SCOPES.map((s) => (
            <label key={s.id} className="switch-row">
              <Switch label={s.label} checked={scopes.includes(s.id)} onChange={(on) => setScopes((x) => (on ? [...x, s.id] : x.filter((y) => y !== s.id)))} />
              {s.label}
            </label>
          ))}
        </FormRow>
      )}
    </Sheet>
  );
}
