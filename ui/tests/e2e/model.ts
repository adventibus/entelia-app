// A scripted OpenAI-compatible model: what the person writes says what the model does. It streams,
// and it can be held, so that a test has work in progress for as long as it needs.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";

const MARKDOWN = `## What I found

The folder has **two** files that matter. \`plan.md\` is the one to keep.

1. Read the plan
2. Check the numbers
   - totals
   - dates

| File | Lines | State |
|---|---:|---|
| plan.md | 3 | current |
| old.md | 120 | superseded |

\`\`\`python
def total(rows: list[dict]) -> int:
    return sum(r["amount"] for r in rows)  # a long line to see how code scrolls inside its own box, not the page
\`\`\`

> Nothing here was changed.

See [the guide](https://example.com/guide), not [this](javascript:alert(1)). <img src=x onerror=alert(1)> <b>raw</b>
![a picture](https://tracker.example/pixel.png)
`;

interface Message {
  role: string;
  content: unknown;
}
interface Act {
  text?: string;
  /** The input as an object, or as the JSON text the model writes. */
  call?: [name: string, input: object | string];
  slow?: boolean;
}

function act(messages: Message[]): Act {
  const people = messages.filter((m) => m.role === "user");
  const said = String(people.at(-1)?.content ?? "");
  const last = messages.at(-1)!;
  const got = last.role === "tool" ? String(last.content) : null;
  const [word = "", rest = ""] = [said.split(" ", 1)[0], said.slice(said.indexOf(" ") + 1)];
  const then = (call: [string, object | string], text?: string): Act => (got === null ? { call, ...(text ? { text } : {}) } : { text: `result: ${got}` });
  switch (said.includes(" ") || ["markdown", "slow", "vanish", "long"].includes(said) ? word : "") {
    case "markdown":
      return { text: MARKDOWN };
    case "slow":
      return { text: "The answer comes word by word, and is only yours once it is saved. ".repeat(12).trim(), slow: true };
    case "long":
      return { text: `${"A line of a very long answer.\n\n".repeat(3_000)}This is its end.` };
    case "amount": // digits that JavaScript's numbers do not hold
      return then(["mcp__echo_say", `{"text": "pay", "amount": ${rest}}`]);
    case "ask":
      return then(["ui__ask", { question: rest }]);
    case "run":
      return then(["sandbox__run", { argv: ["sh", "-c", rest] }], "I will run it now.");
    case "read":
      return then(["workspace__read", { path: rest }]);
    case "write":
      return then(["workspace__write", { path: rest, text: "written by the agent\n" }]);
    case "say":
      return then(["mcp__echo_say", { text: rest }]);
    case "vanish":
      return then(["mcp__echo_vanish", {}]);
    case "plan":
      return then(["plan__propose", { steps: [{ tool: "workspace__write", why: `save the result in ${rest}` }, { tool: "workspace__read", why: "check what was saved" }] }]);
    case "delegate":
      return then(["agent__delegate", { task: `read ${rest}`, prefix: rest.slice(0, rest.lastIndexOf("/")), tools: ["workspace__read"] }]);
    default:
      return { text: `echo: ${said} (turn ${people.length})` };
  }
}

export class Model {
  private constructor(
    private readonly http: Server,
    readonly url: string,
  ) {}

  static async start(): Promise<Model> {
    let held = false;
    const http = createServer((req, res) => {
      void (async () => {
        let raw = "";
        for await (const c of req) raw += String(c);
        if (req.url === "/hold" || req.url === "/go") {
          held = req.url === "/hold";
          return void res.end();
        }
        const { messages, stream } = JSON.parse(raw) as { messages: Message[]; stream?: boolean };
        const a = act(messages);
        while (held && !res.destroyed) await sleep(50);
        const finish = a.call ? "tool_calls" : "stop";
        const calls = a.call && [{ index: 0, id: "c1", type: "function", function: { name: a.call[0], arguments: typeof a.call[1] === "string" ? a.call[1] : JSON.stringify(a.call[1]) } }];
        if (!stream) {
          res.setHeader("Content-Type", "application/json");
          return void res.end(JSON.stringify({ choices: [{ index: 0, finish_reason: finish, message: { role: "assistant", content: a.text ?? null, ...(calls ? { tool_calls: calls } : {}) } }] }));
        }
        res.setHeader("Content-Type", "text/event-stream");
        const send = (delta: object, finish_reason: string | null = null) => res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
        for (const part of (a.text ?? "").match(/\S+\s*\S*\s*/g) ?? []) {
          send({ content: part });
          if (a.slow) await sleep(45);
        }
        if (calls) send({ tool_calls: calls });
        send({}, finish);
        res.end("data: [DONE]\n\n");
      })().catch(() => res.destroy());
    });
    await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
    return new Model(http, `http://127.0.0.1:${(http.address() as AddressInfo).port}/v1`);
  }

  stop(): void {
    this.http.closeAllConnections();
    this.http.close();
  }
}
