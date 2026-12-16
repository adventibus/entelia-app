// The installation's settings (docs/plans/mvp.md §2, /local/settings). A key is written and never read
// back: `has_key` says that one is kept.
export interface ModelSettings {
  driver: "openai-compatible" | "anthropic" | string;
  model: string;
  endpoint?: string;
  has_key?: boolean;
}

export interface McpServer {
  command: string[];
  env?: Record<string, string>;
}

export interface LocalSettings {
  model?: ModelSettings;
  mcp_servers?: Record<string, McpServer>;
  sandbox?: { driver: string };
}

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
    ...(d.key ? { api_key: d.key } : {}),
  };
}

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
