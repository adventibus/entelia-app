// The installation's settings (docs/plans/mvp.md §2, /local/settings). A key is written and never read
// back: `has_key` says that one is kept.
export type ModelState = { ok: true } | { error: string } | null;
export type ServerState = { tools: number; left_out: string[] } | { error: string } | null;

export interface ModelSettings {
  driver: "openai-compatible" | "anthropic" | string;
  model: string;
  endpoint?: string;
  has_key?: boolean;
  /** What was last found of it; null before its first use. */
  state?: ModelState;
}

export interface McpServer {
  command?: string[];
  url?: string;
  env?: Record<string, string>;
  has_key?: boolean;
  state?: ServerState;
}

export interface LocalSettings {
  model?: ModelSettings | null;
  mcp_servers?: Record<string, McpServer>;
  sandbox?: string;
  /** Which of them this machine has. */
  sandboxes?: Record<string, boolean>;
}

export const errorOf = (s: ModelState | ServerState | undefined): string | null => (s && "error" in s ? s.error : null);

export interface ModelDraft {
  driver: string;
  model: string;
  endpoint: string;
  /** "" leaves the kept key as it is. */
  key: string;
}

export function modelProblem(d: ModelDraft, hasKey: boolean): Partial<Record<keyof ModelDraft, string>> {
  const out: Partial<Record<keyof ModelDraft, string>> = {};
  if (!d.model.trim()) out.model = "Enter the model's name, as its provider writes it.";
  if (d.driver === "openai-compatible" && !/^https?:\/\/\S+$/.test(d.endpoint.trim())) out.endpoint = "Enter the address, beginning with http:// or https://.";
  if (d.driver === "anthropic" && !d.key && !hasKey) out.key = "Anthropic needs a key.";
  return out;
}

export function modelBody(d: ModelDraft): Record<string, unknown> {
  return {
    driver: d.driver,
    model: d.model.trim(),
    ...(d.driver === "openai-compatible" ? { endpoint: d.endpoint.trim() } : {}),
    ...(d.key ? { key: d.key } : {}),
  };
}

/** The key is kept only for the address it was given for (the host drops it when that changes). */
export const keyStays = (d: ModelDraft, was: ModelSettings | null | undefined): boolean =>
  Boolean(was?.has_key) && d.driver === was!.driver && (d.driver !== "openai-compatible" || d.endpoint.trim() === (was!.endpoint ?? ""));

/** A command line as a list of words: quotes group, nothing is expanded. */
export function words(line: string): string[] {
  const out: string[] = [];
  for (const m of line.matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g)) out.push(m[1] !== undefined ? m[1].replace(/\\(.)/g, "$1") : (m[2] ?? m[3])!);
  return out;
}

export const line = (argv: string[]): string => argv.map((a) => (/^[^\s"']+$/.test(a) ? a : `"${a.replace(/(["\\])/g, "\\$1")}"`)).join(" ");

export function envOf(text: string): Record<string, string> | null {
  const out: Record<string, string> = {};
  for (const l of text.split("\n")) {
    if (!l.trim()) continue;
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(l);
    if (!m) return null;
    out[m[1]!] = m[2]!;
  }
  return out;
}
