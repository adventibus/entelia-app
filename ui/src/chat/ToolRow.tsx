// One tool call: a line that says what was done and how it ended; opened, what was asked and answered.
import { Collapsible } from "@base-ui/react/collapsible";
import { clsx } from "clsx";
import { outcome, type ToolCall } from "../api/types";
import { Icon } from "../components/Icon";
import { printExact } from "../lib/exact";
import { describe, outcomeWord } from "../lib/tools";
import { Cut } from "./Cut";

const pretty = (v: unknown): string => (typeof v === "string" ? v : printExact(v, 2));

function Block({ label, text }: { label: string; text: string }) {
  return (
    <div className="tool-block">
      <div className="tool-block-label">{label}</div>
      <pre tabIndex={0}>{text}</pre>
    </div>
  );
}

function Detail({ call, content }: { call: ToolCall; content: unknown }) {
  const ok = (content as { ok?: Record<string, unknown> } | undefined)?.ok;
  if (call.name === "sandbox__run" && ok && typeof ok.stdout === "string") {
    const err = typeof ok.stderr === "string" ? ok.stderr : "";
    return (
      <>
        {ok.stdout && <Block label="Output" text={ok.stdout} />}
        {err && <Block label="Error output" text={err} />}
        {!ok.stdout && !err && <p className="meta">No output. Exit {String(ok.exit)}.</p>}
      </>
    );
  }
  // cut where it was given: a service's answer (`truncated` is its beginning), or a subagent's
  const begins = typeof ok?.truncated === "string" ? ok.truncated : undefined;
  const only = begins !== undefined ? begins : ok && typeof ok.truncated === "object" && typeof ok.text === "string" ? ok.text : ok && Object.keys(ok).length === 1 ? Object.values(ok)[0] : undefined;
  return (
    <>
      <Block label={call.name === "agent__delegate" ? "Task" : "Asked"} text={call.name === "agent__delegate" ? pretty(call.input.task) : pretty(call.input)} />
      {call.name === "agent__delegate" && (
        <p className="meta">
          Works in {String(call.input.prefix)}, {call.input.write ? "and may change files there" : "read only"}.{" "}
          {Array.isArray(call.input.tools) ? (call.input.tools.length ? `Tools: ${call.input.tools.join(", ")}.` : "No tools.") : "All the agent's tools."}
        </p>
      )}
      {content !== undefined && <Block label="Answered" text={pretty(typeof only === "string" ? only : (ok ?? content))} />}
      {begins !== undefined && <p className="meta unsure">This is only the beginning of the answer. The rest was too large to keep.</p>}
      <Cut of={ok} />
    </>
  );
}

export function ToolRow({ call, content, waiting }: { call: ToolCall; content: unknown; waiting?: boolean }) {
  const done = content !== undefined;
  const carried = outcome(content) === "ok";
  const { verb, subject } = describe(call, done, carried);
  const word = done ? outcomeWord(call, content) : { tone: "quiet" as const, text: waiting ? "waits for you" : "" };
  return (
    <Collapsible.Root className={clsx("tool", !done && "tool-running")}>
      <Collapsible.Trigger className="tool-line">
        <Icon name="chevron" size={12} className="tool-chevron" />
        <span className="tool-verb">{verb}</span>
        {subject && <span className={clsx("tool-subject ellipsis", !["ui__ask", "agent__delegate"].includes(call.name) && "mono")}>{subject}</span>}
        {word.text && <span className={clsx("tool-outcome", `tool-${word.tone}`)}>{word.text}</span>}
      </Collapsible.Trigger>
      <Collapsible.Panel className="tool-detail selectable">
        <Detail call={call} content={content} />
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}
