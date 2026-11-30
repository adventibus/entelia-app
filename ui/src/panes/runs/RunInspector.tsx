// The run's inspector. Nothing selected: the run (its open tasks with answer controls, facts, input,
// result). An agent box: that agent (AgentSection). A promise, a call or a timeline event: that record.
import type { RunDetail, Task } from "../../api/types";
import { useData } from "../../store/data";
import { useUi } from "../../store/ui";
import { formatRoute } from "../../lib/route";
import { runStatus } from "../../lib/status";
import { clock } from "../../lib/time";
import { pretty } from "../../lib/json";
import { Inspector, InspectorSection, FactList, InspectorEmpty } from "../../components/Inspector";
import { StatusDot } from "../../components/StatusDot";
import { Disclosure } from "../../components/Disclosure";
import { CodeBlock } from "../../components/CodeBlock";
import { OpenTasks } from "./OpenTasks";
import { AgentSection } from "./AgentSection";
import { CallSection } from "./CallSection";
import { PromiseSection, StepSection } from "./RecordSections";
import "./RunInspector.css";

export function RunInspector({ id }: { id: string }) {
  const sidebarOpen = useUi((s) => s.sidebarOpen);
  const bundle = useData((s) => s.runDetail[id]);
  const tasks = useData((s) => s.tasks);
  const browsing = useData((s) => Boolean(s.caps?.capabilities.workspace_management));
  const selection = useUi((s) => s.selection);
  const run = bundle?.run;
  const runTasks = (tasks ?? []).filter((t) => t.run === id);
  const call = selection.call ? bundle?.invocations.find((c) => c.id === selection.call) : undefined;
  const agent = selection.agentBox ? run?.agents.find((a) => a.id === selection.agentBox) : undefined;
  const promise = selection.promise ? bundle?.promises.find((p) => p.id === selection.promise) : undefined;
  const step = selection.step !== null ? bundle?.steps.find((e) => e.seq === selection.step) : undefined;
  const missing = selection.call || selection.agentBox || selection.promise || selection.step !== null;
  return (
    // Three columns: the inspector docks only when the open run keeps a usable width beside it.
    <Inspector label="Inspector" dockAt={sidebarOpen ? 1280 : 1060}>
      {!run ? (
        <InspectorEmpty>Loading…</InspectorEmpty>
      ) : call ? (
        <CallSection call={call} />
      ) : agent ? (
        <AgentSection run={run} agent={agent} tasks={runTasks.filter((t) => t.agent === agent.id)} promises={bundle?.promises ?? []} />
      ) : promise ? (
        <PromiseSection promise={promise} />
      ) : step ? (
        <StepSection event={step} />
      ) : missing ? (
        <InspectorEmpty>It is no longer part of this run.</InspectorEmpty>
      ) : (
        <RunSection run={run} tasks={runTasks} browsing={browsing} />
      )}
    </Inspector>
  );
}

function RunSection({ run, tasks, browsing }: { run: RunDetail; tasks: Task[]; browsing: boolean }) {
  return (
    <>
      <OpenTasks tasks={tasks} />
      <InspectorSection title="Run">
        <FactList
          facts={[
            ["Agent", run.agent],
            ["Status", <StatusDot status={runStatus(run)} />],
            ["Agents", <span className="num">{run.agents.length}</span>],
            ["Promises", <span className="num">{run.promises}</span>],
            ["Started", clock(run.created)],
            ["Updated", clock(run.updated)],
            [
              "Workspace",
              run.workspace ? browsing ? <a href={formatRoute({ pane: "workspaces", id: run.workspace })}>{run.workspace}</a> : <span className="mono">{run.workspace}</span> : "None",
            ],
          ]}
        />
      </InspectorSection>
      {run.definitions.length > 1 && (
        <InspectorSection title="Definitions">
          <ul className="insp-list">
            {run.definitions.map((d) => (
              <li key={d}>
                <a href={formatRoute({ pane: "agents", id: d })}>{d}</a>
              </li>
            ))}
          </ul>
        </InspectorSection>
      )}
      {run.input !== undefined && (
        <InspectorSection>
          <Disclosure label="Input">
            <CodeBlock>{pretty(run.input)}</CodeBlock>
          </Disclosure>
        </InspectorSection>
      )}
      {run.result != null && (
        <InspectorSection title={run.status === "failed" ? "Error" : "Result"}>
          <CodeBlock>{pretty(run.result)}</CodeBlock>
        </InspectorSection>
      )}
    </>
  );
}
