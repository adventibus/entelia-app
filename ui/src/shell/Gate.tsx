// What is shown before the app: sign-in, the installation's first run, and a start that failed.
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "../components/Button";
import { TextField } from "../components/Field";
import { Icon } from "../components/Icon";
import type { LocalSettings } from "../settings/local";
import { ModelForm } from "../settings/ModelForm";
import { core } from "../store/core";
import { useApp } from "../store/state";

function Frame({ title, children, wide }: { title: string; children: ReactNode; wide?: boolean }) {
  return (
    <main className="gate">
      <div className={wide ? "gate-box gate-wide" : "gate-box"}>
        <span className="mark" aria-hidden="true">
          <Icon name="logo" size={20} />
        </span>
        <h1 className="gate-title">{title}</h1>
        {children}
      </div>
    </main>
  );
}

export function Loading() {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setLate(true), 400);
    return () => clearTimeout(t);
  }, []);
  return <main className="gate">{late && <p role="status">Connecting…</p>}</main>;
}

export function Broken({ error }: { error: string }) {
  return (
    <Frame title="Entelia cannot start">
      <p role="alert">{error}</p>
      <Button variant="prominent" onClick={() => void core.start()}>
        Try again
      </Button>
    </Frame>
  );
}

export function TokenForm({ onToken, label = "Sign in" }: { onToken: (t: string) => void; label?: string }) {
  const [token, setToken] = useState("");
  return (
    <form
      className="gate-form"
      onSubmit={(e) => {
        e.preventDefault();
        onToken(token);
      }}
    >
      <label htmlFor="token">Access token</label>
      <TextField id="token" type="password" value={token} onChange={(e) => setToken(e.target.value)} />
      <Button type="submit" variant="prominent" disabled={!token.trim()}>
        {label}
      </Button>
    </form>
  );
}

export function SignIn({ error }: { error?: string }) {
  const auth = useApp((s) => s.config?.auth);
  const [busy, setBusy] = useState(false);
  useEffect(() => setBusy(false), [error]);
  return (
    <Frame title="Sign in to Entelia">
      {error && (
        <p className="bad" role="alert">
          {error}
        </p>
      )}
      {auth?.kind === "oidc" ? (
        <>
          <p className="secondary">You sign in at {new URL(auth.issuer).host} and come back here.</p>
          <Button
            variant="prominent"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void core.signIn().finally(() => setBusy(false));
            }}
          >
            Sign in
          </Button>
        </>
      ) : (
        <>
          <p className="secondary">Open Entelia from its window or its link to sign in by itself, or paste its access token.</p>
          <TokenForm onToken={(t) => void core.signIn(t)} />
        </>
      )}
    </Frame>
  );
}

export function FirstRun() {
  const phase = useApp((s) => s.phase);
  const status = phase.at === "local" ? phase.status : null;
  const [settings, setSettings] = useState<LocalSettings | null>(null);
  const state = status?.state;
  useEffect(() => {
    if (state === "settings" || state === "error")
      core.http!.call<LocalSettings>("GET", "/local/settings").then(
        (a) => setSettings(a.status === 200 ? a.body : {}),
        () => setSettings({}),
      );
  }, [state]);
  if (!status) return null;
  if (state === "starting")
    return (
      <Frame title="Starting Entelia">
        <p className="secondary" role="status">
          The first start takes a minute. This page goes on by itself.
        </p>
        <progress className="progress" aria-label="Starting" />
      </Frame>
    );
  return (
    <Frame title={state === "error" ? "Entelia could not start" : "Choose a model"} wide>
      {state === "error" ? (
        <p className="bad selectable" role="alert">
          {status.error ?? "The system stopped while it was starting."}
        </p>
      ) : (
        <p className="secondary">Entelia runs on this machine and needs a language model to work with. You can change it later in Settings.</p>
      )}
      {state !== "error" && status.error && (
        <p className="bad" role="alert">
          {status.error}
        </p>
      )}
      {settings && (
        <ModelForm
          current={settings.model}
          submit="Save and start"
          onSaved={() => void core.continueLocal()}
          extra={state === "error" ? <Button onClick={() => void core.continueLocal()}>Look again</Button> : undefined}
        />
      )}
    </Frame>
  );
}
