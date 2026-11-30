// Layout of a run's graph. Each agent is a box holding the states its own definition declares, left to right
// from its start, with `finish` and `fail` at the end when it may reach them. Every declared transition is an
// edge (faint); the transitions the timeline shows it took are drawn in ink with a count. Forward edges that
// skip a state arc above the row, backward ones (and self loops) below it. Children sit in rows under their
// parent.
import type { EngineEvent, RunAgent, StateDecl } from "../../../api/types";
import { agentEnd, agentEnded } from "../../../lib/status";

export const G = { pad: 20, head: 36, stateH: 32, gap: 40, inner: 18, rowGap: 44, colGap: 24, minState: 64, arc: 40, foot: 22 };

export const TERMINALS = ["finish", "fail"] as const;

export type Measure = (text: string) => number;

/** An agent's declared graph: where it starts and, per state, where it may go. */
export interface Declared {
  start: string;
  states: Record<string, StateDecl>;
}

export interface StateNode {
  name: string;
  x: number;
  w: number;
  terminal: boolean;
  declared: boolean;
}

export type Route = "next" | "over" | "back";

export interface Edge {
  from: string;
  to: string;
  declared: boolean;
  /** How often the timeline took it. */
  count: number;
  route: Route;
  /** States skipped (over) or gone back (back); 0 for a self loop. */
  span: number;
}

export interface AgentBox {
  agent: RunAgent;
  nodes: Map<string, StateNode>;
  edges: Edge[];
  /** Where it is: its state, the terminal it ended at, or null once terminated (TERM, KILL). */
  current: string | null;
  ended: boolean;
  /** Open promises by label, for "waits on". */
  waits: { label: string; open: number }[];
  /** y of the state row inside the box. */
  rowY: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RunLayout {
  boxes: Map<string, AgentBox>;
  width: number;
  height: number;
}

/** Transitions an agent took, from the timeline's commits. `finish`/`fail` actions go to those terminals. */
export function takenOf(agentId: string, events: EngineEvent[]): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = [];
  for (const e of events) {
    if (e.kind !== "step.committed" || e.detail.agent !== agentId) continue;
    const from = String(e.detail.from ?? "");
    const action = String(e.detail.action ?? "");
    const to = action === "finish" || action === "fail" ? action : String(e.detail.to ?? "");
    if (from && to) out.push({ from, to });
  }
  return out;
}

/** States in reading order: breadth first from the start along `to`, then the rest as declared. */
export function stateOrder(declared: Declared | undefined, extra: string[] = []): string[] {
  const names: string[] = [];
  const states = declared?.states ?? {};
  const queue = declared && declared.start in states ? [declared.start] : [];
  const seen = new Set(queue);
  while (queue.length) {
    const s = queue.shift()!;
    names.push(s);
    for (const t of states[s]?.to ?? []) {
      if (t in states && !seen.has(t)) {
        seen.add(t);
        queue.push(t);
      }
    }
  }
  for (const s of Object.keys(states)) if (!seen.has(s)) (seen.add(s), names.push(s));
  // A state only the timeline names (a definition the app could not load) still gets a node.
  for (const s of extra) if (!seen.has(s) && !(TERMINALS as readonly string[]).includes(s)) (seen.add(s), names.push(s));
  return names;
}

export function layoutAgent(agent: RunAgent, declared: Declared | undefined, events: EngineEvent[], measure: Measure): AgentBox {
  const taken = takenOf(agent.id, events);
  const ended = agentEnded(agent);
  const names = stateOrder(declared, [...taken.flatMap((t) => [t.from, t.to]), agent.state]);
  const declaredEdges = new Set<string>();
  for (const [from, decl] of Object.entries(declared?.states ?? {})) for (const to of decl.to) declaredEdges.add(`${from}\u0000${to}`);
  const reach = new Set([...declaredEdges].map((k) => k.split("\u0000")[1]!).concat(taken.map((t) => t.to)));
  const terminals = TERMINALS.filter((t) => reach.has(t));

  const nodes = new Map<string, StateNode>();
  let x = G.inner;
  for (const name of [...names, ...terminals]) {
    const terminal = (TERMINALS as readonly string[]).includes(name);
    const w = Math.max(terminal ? 48 : G.minState, Math.ceil(measure(name)) + 28);
    nodes.set(name, { name, x, w, terminal, declared: terminal || Boolean(declared?.states[name]) });
    x += w + G.gap;
  }
  const order = [...nodes.keys()];
  const index = (s: string) => order.indexOf(s);

  const edges = new Map<string, Edge>();
  const edge = (from: string, to: string): Edge | undefined => {
    const key = `${from}\u0000${to}`;
    let e = edges.get(key);
    if (!e && nodes.has(from) && nodes.has(to)) {
      const d = index(to) - index(from);
      e = { from, to, declared: declaredEdges.has(key), count: 0, route: d === 1 ? "next" : d > 1 ? "over" : "back", span: Math.abs(d) };
      edges.set(key, e);
    }
    return e;
  };
  for (const key of declaredEdges) {
    const [from, to] = key.split("\u0000") as [string, string];
    edge(from, to);
  }
  for (const t of taken) {
    const e = edge(t.from, t.to);
    if (e) e.count += 1;
  }

  // An ended agent points at the terminal it reached; a terminated one (TERM, KILL) at none.
  const end = agentEnd(agent);
  const current = !ended ? agent.state : end === "finish" || end === "fail" ? end : null;
  const openSet = new Set(agent.open);
  const waits = ended
    ? []
    : Object.entries(agent.labels)
        .map(([label, ids]) => ({ label, open: ids.filter((id) => openSet.has(id)).length }))
        .filter((w) => w.open > 0);
  const list = [...edges.values()];
  const over = list.some((e) => e.route === "over");
  const back = list.some((e) => e.route === "back");
  const rowY = G.head + G.inner + (over ? G.arc : 0);
  const headW = Math.ceil(measure(shortId(agent))) + Math.ceil(measure(agent.definition)) + 150;
  return {
    agent,
    nodes,
    edges: list,
    current,
    ended,
    waits,
    rowY,
    x: 0,
    y: 0,
    width: Math.max(x - G.gap + G.inner, headW),
    height: rowY + G.stateH + (back ? G.arc : 0) + G.inner + (waits.length ? G.foot : 0),
  };
}

/** How high an arc rises (or sinks) for the states it spans: wider spans arc further, within the band. */
export function arcHeight(span: number): number {
  return Math.min(G.arc - 6, 14 + 6 * Math.min(span, 3));
}

/** An agent's name in its box: the run id for the root, the last part of a child's id otherwise. */
export function shortId(agent: Pick<RunAgent, "id" | "parent">): string {
  if (!agent.parent) return agent.id;
  return agent.id.startsWith(`${agent.parent}/`) ? agent.id.slice(agent.parent.length + 1) : agent.id;
}

/** The whole run: roots on top, each agent's children in rows under it, wrapping at maxWidth. */
export function layoutRun(
  agents: RunAgent[],
  declared: (definition: string) => Declared | undefined,
  events: EngineEvent[],
  maxWidth: number,
  measure: Measure,
): RunLayout {
  const boxes = new Map(agents.map((a) => [a.id, layoutAgent(a, declared(a.definition), events, measure)]));
  const kids = (id: string) => agents.filter((a) => a.parent === id && boxes.has(a.id));
  let width = 0;
  let height = 0;
  const place = (id: string, x: number, y: number): number => {
    const b = boxes.get(id)!;
    b.x = x;
    b.y = y;
    width = Math.max(width, x + b.width);
    height = Math.max(height, y + b.height);
    const children = kids(id);
    let cx = x + 24;
    let cy = y + b.height + G.rowGap;
    let rowH = 0;
    for (const child of children) {
      const cb = boxes.get(child.id)!;
      if (cx > x + 24 && cx + cb.width > maxWidth) {
        cx = x + 24;
        cy += rowH + G.rowGap;
        rowH = 0;
      }
      const used = place(child.id, cx, cy);
      cx += cb.width + G.colGap;
      rowH = Math.max(rowH, used);
    }
    return Math.max(b.height, children.length ? cy + rowH - y : 0);
  };
  const roots = agents.filter((a) => !a.parent || !boxes.has(a.parent));
  let y = G.pad;
  for (const r of roots) y += place(r.id, G.pad, y) + G.rowGap;
  return { boxes, width: width + G.pad, height: height + G.pad };
}
