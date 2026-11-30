// The open run: toolbar (id, agent · status, Graph | Timeline | Promises | Calls [| Files], Terminate…,
// inspector), an info bar only while the run needs a person, then the chosen view.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useData, workspaceBrowsing } from "../../store/data";
import { ui } from "../../store/ui";
import { navigate, type RunView as View } from "../../lib/route";
import { isEnded, runStatus } from "../../lib/status";
import { faultSummary } from "../../lib/needs";
import { declaredGraph, personAgents } from "../../lib/run";
import { useSizeClass } from "../../lib/media";
import { Toolbar } from "../../components/Toolbar";
import { Segmented } from "../../components/Segmented";
import { StatusDot } from "../../components/StatusDot";
import { Button } from "../../components/Button";
import { InspectorToggle } from "../../components/Inspector";
import { InfoBar } from "../../components/InfoBar";
import { EmptyState } from "../../components/EmptyState";
import { GraphView } from "./GraphView";
import { CallsView } from "./CallsView";
import { TimelineView } from "./TimelineView";
import { PromisesView } from "./PromisesView";
import { WorkspaceBrowser } from "../workspaces/WorkspaceBrowser";

const VIEWS: { value: View; label: string }[] = [
  { value: "graph", label: "Graph" },
  { value: "timeline", label: "Timeline" },
  { value: "promises", label: "Promises" },
  { value: "calls", label: "Calls" },
];

const EMPTY: never[] = [];

export function RunView({ id, view }: { id: string; view: View }) {
  const bundle = useData((s) => s.runDetail[id]);
  const error = useData((s) => s.errors[`run:${id}`]);
  const registry = useData((s) => s.agents);
  const definitions = useData((s) => s.definitions);
  const tasks = useData((s) => s.tasks);
  const files = useData(workspaceBrowsing);
  const size = useSizeClass();
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => setScrolled(false), [view, id]);
  const run = bundle?.run;
  const promises = bundle?.promises ?? EMPTY;
  const steps = bundle?.steps ?? EMPTY;
  const declared = useCallback((d: string) => declaredGraph(d, definitions, registry), [definitions, registry]);
  const person = useMemo(() => (run ? personAgents(run, tasks, promises) : new Set<string>()), [run, tasks, promises]);
  const back = size === "narrow" ? () => navigate({ pane: "runs" }) : undefined;
  const views = files ? [...VIEWS, { value: "files" as const, label: "Files" }] : VIEWS;
  const shown: View = view === "files" && !files ? "graph" : view;

  if (!run) {
    return (
      <div className="column">
        <Toolbar title={id} sidebarToggle={size === "narrow"} {...(back ? { onBack: back } : {})} status />
        {error ? <EmptyState title="Can't Open Run">{error}</EmptyState> : <EmptyState title="Loading…" />}
      </div>
    );
  }

  const status = runStatus(run);
  const task = (tasks ?? []).find((t) => t.run === run.id);
  const unknown = run.attention.find((a) => a.kind === "unknown");
  const fault = run.attention.find((a) => a.kind === "fault");
  const unknownEffect = unknown ? (promises.find((p) => p.id === unknown.invocation)?.effect ?? "an effect") : "";

  return (
    <div className="column">
      <Toolbar
        title={run.id}
        subtitle={
          <>
            <span className="ellipsis">{run.agent}</span>
            <span aria-hidden="true">·</span>
            <StatusDot status={status} />
          </>
        }
        {...(back ? { onBack: back } : {})}
        sidebarToggle={size === "narrow"}
        scrolled={scrolled}
        status
        center={<Segmented label="View" value={shown} options={views} onChange={(v) => navigate({ pane: "runs", id, view: v }, true)} />}
        trailing={
          <>
            {!isEnded(run) && (
              <Button variant="destructive" onClick={() => ui.openSheet("terminate", { run: run.id, agent: run.id, label: run.id })}>
                Terminate…
              </Button>
            )}
            <InspectorToggle />
          </>
        }
      />
      {task ? (
        <InfoBar
          action={
            <Button
              small
              onClick={() => {
                ui.select({ agentBox: null, call: null, promise: null, step: null });
                ui.showInspector();
              }}
            >
              Show
            </Button>
          }
        >
          <b>{task.agent === run.id ? run.id : task.agent}</b> is waiting for an answer.
        </InfoBar>
      ) : unknown ? (
        <InfoBar
          action={
            <Button small onClick={() => navigate({ pane: "needs", id: unknown.invocation })}>
              Show
            </Button>
          }
        >
          Whether <b>{unknownEffect}</b> ran is unknown.
        </InfoBar>
      ) : fault?.kind === "fault" ? (
        <InfoBar
          action={
            <Button
              small
              onClick={() => {
                ui.select({ agentBox: fault.agent, call: null, promise: null, step: null });
                ui.showInspector();
              }}
            >
              Show
            </Button>
          }
        >
          <b>{fault.agent}</b> faulted: {faultSummary(fault.fault.reason)}
        </InfoBar>
      ) : null}
      {shown === "graph" && <GraphView run={run} steps={steps} declared={declared} needsPerson={person} onScrolled={setScrolled} />}
      {shown === "timeline" && <TimelineView run={run} steps={steps} complete={bundle?.stepsComplete !== false} onScrolled={setScrolled} />}
      {shown === "promises" && <PromisesView promises={promises} onScrolled={setScrolled} />}
      {shown === "calls" && <CallsView calls={bundle?.invocations ?? EMPTY} onScrolled={setScrolled} />}
      {shown === "files" &&
        (run.workspace ? <WorkspaceBrowser workspace={run.workspace} onScrolled={setScrolled} /> : <EmptyState title="No Workspace">This run has no workspace.</EmptyState>)}
    </div>
  );
}
