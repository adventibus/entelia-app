// The run as a graph: a box per agent with the states its definition declares, the declared transitions
// faint, the ones it took in ink (×n for repeats), the current state outlined in its status colour, a dashed
// outline while it is pending, and what it waits on under the row. Native scrolling; clicking a box selects
// that agent for the inspector.
import { clsx } from "clsx";
import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { EngineEvent, RunDetail } from "../../api/types";
import { agentStatus } from "../../lib/status";
import { StatusDot } from "../../components/StatusDot";
import { ui, useUi } from "../../store/ui";
import { G, arcHeight, layoutRun, shortId, type AgentBox, type Declared, type Edge } from "./graph/layout";
import { measureText } from "./graph/measure";
import "./GraphView.css";

interface Props {
  run: RunDetail;
  steps: EngineEvent[];
  declared: (definition: string) => Declared | undefined;
  /** Agents a person must act for (an open task or an unknown call). */
  needsPerson: Set<string>;
  onScrolled: (scrolled: boolean) => void;
}

export function GraphView({ run, steps, declared, needsPerson, onScrolled }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(900);
  const selected = useUi((s) => s.selection.agentBox);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => entry && setWidth(Math.round(entry.contentRect.width / 40) * 40));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const layout = useMemo(() => layoutRun(run.agents, declared, steps, Math.max(720, width - 2 * G.pad), measureText), [run, steps, declared, width]);
  const boxes = [...layout.boxes.values()];

  return (
    <div
      ref={scroller}
      className="graph-scroller"
      onScroll={(e) => onScrolled(e.currentTarget.scrollTop > 0)}
      onClick={(e) => {
        if (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains("graph")) ui.select({ agentBox: null });
      }}
    >
      <div className="graph" style={{ width: layout.width, height: layout.height }}>
        <svg className="graph-links" width={layout.width} height={layout.height} aria-hidden="true">
          {boxes.map((b) => {
            const parent = b.agent.parent ? layout.boxes.get(b.agent.parent) : undefined;
            return parent ? <ChildLink key={b.agent.id} parent={parent} child={b} /> : null;
          })}
        </svg>
        {boxes.map((b) => (
          <Box key={b.agent.id} box={b} selected={selected === b.agent.id} needsPerson={needsPerson.has(b.agent.id)} />
        ))}
        <svg className="graph-edges" width={layout.width} height={layout.height} aria-hidden="true">
          <defs>
            <marker id="graph-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
              <path d="M0 0L8 4L0 8z" className="graph-arrowhead" />
            </marker>
            <marker id="graph-arrow-faint" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
              <path d="M0 0L8 4L0 8z" className="graph-arrowhead-faint" />
            </marker>
          </defs>
          {boxes.map((b) => (
            <BoxEdges key={b.agent.id} box={b} />
          ))}
        </svg>
      </div>
    </div>
  );
}

const Box = memo(function Box({ box, selected, needsPerson }: { box: AgentBox; selected: boolean; needsPerson: boolean }) {
  const a = box.agent;
  const status = agentStatus(a, needsPerson);
  const pending = a.pending && !box.ended;
  return (
    <div
      className={clsx("agent-box", selected && "agent-box-selected")}
      style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={`${shortId(a)}, ${a.definition}, ${status.word}`}
      onClick={() => ui.select({ agentBox: a.id, call: null, promise: null })}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          ui.select({ agentBox: a.id, call: null, promise: null });
        }
      }}
    >
      <header className="agent-head">
        <b className="ellipsis">{shortId(a)}</b>
        <span className="agent-type ellipsis">{a.definition}</span>
        <StatusDot status={status} className="agent-status" />
      </header>
      {[...box.nodes.values()].map((n) => {
        const now = n.name === box.current;
        const taken = box.edges.some((e) => e.count > 0 && (e.from === n.name || e.to === n.name));
        return (
          <div
            key={n.name}
            className={clsx(
              "state",
              (taken || now) && "state-seen",
              n.terminal && "state-terminal",
              !n.declared && "state-undeclared",
              now && "state-now",
              now && !box.ended && `state-${status.tone}`,
              now && pending && "state-pending",
            )}
            style={{ left: n.x, top: box.rowY, width: n.w, height: G.stateH }}
            title={`${n.name}${now ? ` · ${status.word}` : taken ? " · visited" : " · not reached"}${n.declared ? "" : " · not in the definition"}`}
          >
            {n.name}
          </div>
        );
      })}
      {box.waits.length > 0 && (
        <div className="agent-waits ellipsis" style={{ top: box.height - G.foot - 6 }}>
          {pending ? "Waits on " : "Open: "}
          {box.waits.map((w, i) => (
            <span key={w.label}>
              {i > 0 && ", "}
              <b>{w.label}</b> <span className="num">({w.open})</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
});

function BoxEdges({ box }: { box: AgentBox }) {
  const top = box.y + box.rowY;
  const mid = top + G.stateH / 2;
  const bottom = top + G.stateH;
  // Faint declared edges first, so the taken ones draw over them.
  const edges = [...box.edges].sort((a, b) => Number(a.count > 0) - Number(b.count > 0));
  return (
    <g>
      {edges.map((e) => {
        const a = box.nodes.get(e.from);
        const b = box.nodes.get(e.to);
        if (!a || !b) return null;
        return <EdgePath key={`${e.from}>${e.to}`} edge={e} x1={box.x + a.x} w1={a.w} x2={box.x + b.x} w2={b.w} top={top} mid={mid} bottom={bottom} />;
      })}
    </g>
  );
}

function EdgePath({ edge, x1, w1, x2, w2, top, mid, bottom }: { edge: Edge; x1: number; w1: number; x2: number; w2: number; top: number; mid: number; bottom: number }) {
  const taken = edge.count > 0;
  const cls = clsx(taken ? "edge-taken" : "edge-declared", !edge.declared && "edge-undeclared");
  const marker = taken ? "url(#graph-arrow)" : "url(#graph-arrow-faint)";
  const label = edge.count > 1 ? `×${edge.count}` : null;
  if (edge.route === "next") {
    const sx = x1 + w1;
    const ex = x2;
    return (
      <g className={cls}>
        <path d={`M${sx} ${mid}H${ex - 1}`} markerEnd={marker} />
        {label && (
          <text x={(sx + ex) / 2} y={mid - 6} textAnchor="middle">
            {label}
          </text>
        )}
      </g>
    );
  }
  const h = arcHeight(edge.span);
  const sx = x1 + w1 / 2 + (edge.route === "back" ? -6 : 6);
  const ex = x2 + w2 / 2 + (edge.route === "back" ? 6 : -6);
  if (edge.route === "over") {
    return (
      <g className={cls}>
        <path d={`M${sx} ${top}C${sx} ${top - h} ${ex} ${top - h} ${ex} ${top - 2}`} markerEnd={marker} />
        {label && (
          <text x={(sx + ex) / 2} y={top - h * 0.75 - 4} textAnchor="middle">
            {label}
          </text>
        )}
      </g>
    );
  }
  // Backward, or a self loop (same state: a small loop under it).
  const loop = edge.span === 0;
  const lx = loop ? x1 + w1 / 2 - 10 : sx;
  const rx = loop ? x1 + w1 / 2 + 10 : ex;
  return (
    <g className={cls}>
      <path d={`M${lx} ${bottom}C${lx} ${bottom + h} ${rx} ${bottom + h} ${rx} ${bottom + 2}`} markerEnd={marker} />
      {label && (
        <text x={(lx + rx) / 2} y={bottom + h * 0.75 + 12} textAnchor="middle">
          {label}
        </text>
      )}
    </g>
  );
}

/** Parent to child: down a trunk left of the children, across in the gap above the child's row, then down. */
function ChildLink({ parent, child }: { parent: AgentBox; child: AgentBox }) {
  const trunk = parent.x + 12;
  const gapY = child.y - G.rowGap / 2;
  return <path d={`M${trunk} ${parent.y + parent.height}V${gapY}H${child.x + 24}V${child.y}`} />;
}
