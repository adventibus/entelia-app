// A promise's or call's value: inline values as JSON; values by reference (effect results) read through
// `/api/objects?ref=` only when the person opens them, never through the list.
import { useState } from "react";
import { api, withQuery } from "../api/client";
import type { Value } from "../api/types";
import { pretty } from "../lib/json";
import { Button } from "./Button";
import { CodeBlock } from "./CodeBlock";

/** The object reference a value or journal result names, if any. */
export function refOf(value: unknown): string | null {
  if (value && typeof value === "object") {
    const v = value as { ref?: unknown; $ref?: unknown };
    if (typeof v.ref === "string") return v.ref;
    if (typeof v.$ref === "string") return v.$ref;
  }
  return null;
}

/** `/api/objects` answers `{json}` for JSON content and `{base64}` for anything else. */
export function objectBody(body: unknown): unknown {
  if (body && typeof body === "object") {
    if ("json" in body) return (body as { json: unknown }).json;
    if ("base64" in body) {
      const b64 = String((body as { base64: unknown }).base64);
      try {
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      } catch {
        return `${Math.floor((b64.length * 3) / 4)} bytes of binary data`;
      }
    }
  }
  return body;
}

export function ValueView({ value }: { value: Value | { $ref: string; sha256: string } | { inline: unknown } | null | undefined }) {
  const ref = refOf(value);
  const [loaded, setLoaded] = useState<{ ok: true; body: unknown } | { ok: false; error: string } | null>(null);
  const [busy, setBusy] = useState(false);
  if (value === null || value === undefined) return <p className="secondary">None.</p>;
  if (!ref) return <CodeBlock>{pretty("inline" in value ? value.inline : value)}</CodeBlock>;
  if (loaded?.ok) return <CodeBlock>{pretty(loaded.body)}</CodeBlock>;
  return (
    <>
      <p className="secondary selectable mono ellipsis" title={ref}>
        {ref}
      </p>
      {loaded && !loaded.ok && <p className="insp-problem">{loaded.error}</p>}
      <Button
        small
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            setLoaded({ ok: true, body: objectBody(await api.get(withQuery("api/objects", { ref }))) });
          } catch (error) {
            setLoaded({ ok: false, error: error instanceof Error ? error.message : String(error) });
          }
          setBusy(false);
        }}
      >
        Show Value
      </Button>
    </>
  );
}
