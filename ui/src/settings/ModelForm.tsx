import { useId, useState, type ReactNode } from "react";
import { Button } from "../components/Button";
import { FormRow, TextField } from "../components/Field";
import { PopUpButton } from "../components/PopUpButton";
import { core } from "../store/core";
import { message } from "../store/words";
import { keyStays, modelBody, modelProblem, type LocalSettings, type ModelDraft, type ModelSettings } from "./local";

const KINDS = [
  { value: "openai-compatible", label: "OpenAI-compatible endpoint" },
  { value: "anthropic", label: "Anthropic" },
];

export async function putLocal(change: Record<string, unknown>): Promise<LocalSettings> {
  const a = await core.http!.call<LocalSettings & { error?: string; detail?: string }>("PUT", "/local/settings", change);
  if (a.status !== 200 && a.status !== 202) throw new Error(a.body?.detail ?? "The settings could not be saved.");
  return a.body;
}

export function ModelForm({ current, submit, onSaved, extra }: { current: ModelSettings | null | undefined; submit: string; onSaved: () => void; extra?: ReactNode }) {
  const [d, setD] = useState<ModelDraft>({
    driver: KINDS.some((k) => k.value === current?.driver) ? current!.driver : "openai-compatible",
    model: current?.model ?? "",
    endpoint: current?.endpoint ?? "",
    key: "",
  });
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  const hasKey = keyStays(d, current);
  const bad = tried ? modelProblem(d, hasKey) : {};
  const field = (name: keyof ModelDraft, more: object = {}) => ({
    id: `${id}-${name}`,
    value: d[name],
    "aria-invalid": Boolean(bad[name]),
    "aria-describedby": `${id}-${name}-h`,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setD({ ...d, [name]: e.target.value }),
    ...more,
  });
  const hint = (name: keyof ModelDraft, text: string) => (
    <span id={`${id}-${name}-h`} className={bad[name] ? "bad" : undefined}>
      {bad[name] ?? text}
    </span>
  );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (Object.keys(modelProblem(d, hasKey)).length) return;
        setBusy(true);
        setError(null);
        putLocal({ model: modelBody(d) })
          .then(() => {
            setD({ ...d, key: "" });
            onSaved();
          })
          .catch((x) => setError(message(x)))
          .finally(() => setBusy(false));
      }}
    >
      <FormRow label="Provider">
        <PopUpButton label="Provider" value={d.driver} options={KINDS} onChange={(driver) => setD({ ...d, driver })} />
      </FormRow>
      {d.driver === "openai-compatible" && (
        <FormRow label="Address" htmlFor={`${id}-endpoint`} hint={hint("endpoint", "A hosted service, or a model server on this machine or your network.")}>
          <TextField {...field("endpoint", { type: "url", placeholder: "http://127.0.0.1:11434/v1", inputMode: "url" })} />
        </FormRow>
      )}
      <FormRow label="Model" htmlFor={`${id}-model`} hint={hint("model", "The name its provider uses.")}>
        <TextField {...field("model")} />
      </FormRow>
      <FormRow
        label="Key"
        htmlFor={`${id}-key`}
        hint={hint("key", hasKey ? "A key is set. Leave this empty to keep it." : current?.has_key ? "The key that is set was for another address, and is removed when you save. Enter one for this address if it needs it." : d.driver === "anthropic" ? "Kept on this machine only, and never shown again." : "Leave empty if the server needs none. Kept on this machine only, and never shown again.")}
      >
        <TextField {...field("key", { type: "password", autoComplete: "off", placeholder: hasKey ? "Set" : "" })} />
      </FormRow>
      {error && (
        <p className="bad form-error" role="alert">
          {error}
        </p>
      )}
      <div className="form-actions">
        {extra}
        <Button type="submit" variant="prominent" disabled={busy}>
          {busy ? "Saving…" : submit}
        </Button>
      </div>
    </form>
  );
}
