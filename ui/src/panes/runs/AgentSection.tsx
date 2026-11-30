// One agent of a run: where it is, what it waits on, its fault and how to recover (Continue runs the step
// again; Terminate or Kill ends it), its tasks, its children, and its data. Pause, Continue, Send Message…,
// Terminate… and Kill… act on it (TERM and KILL on its subtree).
import type { PromiseRecord, RunAgent, RunDetail, Task } from "../../api/types";
import { ui } from "../../store/ui";
import { actions } from "../../store/actions";
import { formatRoute } from "../../lib/route";
import { agentEnded, agentStatus } from "../../lib/status";
import { faultSummary } from "../../lib/needs";
import { shortId } from "./graph/layout";
import { pretty } from "../../lib/json";
import { InspectorSection, FactList } from "../../components/Inspector";
import { StatusDot } from "../../components/StatusDot";
import { Disclosure } from "../../components/Disclosure";
import { CodeBlock } from "../../components/CodeBlock";
import { Button } from "../../components/Button";
import { ActionButton } from "../../components/ActionButton";
import { OpenTasks } from "./OpenTasks";

interface Props {
  run: RunDetail;
  agent: RunAgent;
  tasks: Task[];
  promises: PromiseRecord[];
}

export function AgentSection({ run, agent, tasks, promises }: Props) {
  const ended = agentEnded(agent);
  const unknown = run.attention.some((a) => a.kind === "unknown" && promises.some((p) => p.id === a.invocation && p.owner === agent.id));
  const status = agentStatus(agent, tasks.length > 0 || unknown);
  const children = run.agents.filter((a) => a.parent === agent.id);
  const label = shortId(agent);
  const open = new Set(agent.open);
  const waits = Object.entries(agent.labels).filter(([, ids]) => ids.some((id) => open.has(id)));
  const stopped = agent.life === "stopped";
  const faulted = agent.life === "faulted";
  return (
    <>
      <InspectorSection title="Agent">
        <p className="insp-title ellipsis" title={agent.id}>
          {agent.id}
        </p>
        <FactList
          facts={[
            ["Definition", <a href={formatRoute({ pane: "agents", id: agent.definition })}>{agent.definition}</a>],
            ["Status", <StatusDot status={status} />],
            ["State", agent.state],
            ["Step", <span className="num">{agent.step}</span>],
            ["Pending", agent.pending ? "Yes, until its next event" : "No"],
            ["Messages", <span className="num">{agent.inbox}</span>],
            ["Events", <span className="num">{`${agent.handled ?? 0} of ${agent.seq} handled`}</span>],
          ]}
        />
      </InspectorSection>
      {agent.fault && (
        <InspectorSection
          title={agent.fault.kind === "invalid" ? "Transition Refused" : "Faulted"}
          actions={
            faulted ? (
              <>
                <ActionButton variant="prominent" act={(op) => actions.signal(run.id, agent.id, "CONT", undefined, op)}>
                  Run Step Again
                </ActionButton>
                <Button variant="destructive" onClick={() => ui.openSheet("terminate", { run: run.id, agent: agent.id, label })}>
                  Terminate…
                </Button>
              </>
            ) : undefined
          }
        >
          <p className="selectable">{faultSummary(agent.fault.reason)}</p>
          <p className="secondary">
            Step {agent.fault.step}, attempt {agent.fault.ep}. Nothing in the agent changed; running the step again retries it from the same state.
          </p>
          <Disclosure label="Details">
            <CodeBlock>{agent.fault.reason}</CodeBlock>
          </Disclosure>
        </InspectorSection>
      )}
      <OpenTasks tasks={tasks} />
      {waits.length > 0 && !ended && (
        <InspectorSection title={agent.pending ? "Waits On" : "Open Promises"}>
          <ul className="insp-list">
            {waits.map(([labelName, ids]) => (
              <li key={labelName}>
                <b>{labelName}</b>{" "}
                <span className="secondary num">
                  {ids.filter((id) => open.has(id)).length} of {ids.length} open
                </span>
                <div>
                  {ids
                    .filter((id) => open.has(id))
                    .map((id) => (
                      <button key={id} type="button" className="insp-link mono" onClick={() => ui.select({ promise: id, agentBox: null })}>
                        {id}
                      </button>
                    ))}
                </div>
              </li>
            ))}
          </ul>
        </InspectorSection>
      )}
      {children.length > 0 && (
        <InspectorSection title="Children">
          <ul className="insp-list">
            {children.map((c) => (
              <li key={c.id} className="insp-child">
                <button type="button" className="insp-link" onClick={() => ui.select({ agentBox: c.id })}>
                  {shortId(c)}
                </button>
                <StatusDot status={agentStatus(c)} className="meta" />
              </li>
            ))}
          </ul>
        </InspectorSection>
      )}
      {agent.result != null && (
        <InspectorSection title={agent.how === "fail" ? "Error" : "Result"}>
          <CodeBlock>{pretty(agent.result)}</CodeBlock>
        </InspectorSection>
      )}
      <InspectorSection>
        <Disclosure label="Input">
          <CodeBlock>{pretty(agent.input)}</CodeBlock>
        </Disclosure>
        <Disclosure label="Data">
          <CodeBlock>{pretty(agent.data)}</CodeBlock>
        </Disclosure>
      </InspectorSection>
      {!ended && (
        <InspectorSection
          actions={
            <>
              {!faulted && (
                // Keyed by the intent, so Pause and Continue never share an operation id.
                <ActionButton key={stopped ? "cont" : "stop"} act={(op) => actions.signal(run.id, agent.id, stopped ? "CONT" : "STOP", undefined, op)}>
                  {stopped ? "Continue" : "Pause"}
                </ActionButton>
              )}
              <Button onClick={() => ui.openSheet("sendMessage", { run: run.id, agent: agent.id, label })}>Send Message…</Button>
              {!faulted && (
                <Button variant="destructive" onClick={() => ui.openSheet("terminate", { run: run.id, agent: agent.id, label })}>
                  Terminate…
                </Button>
              )}
              <Button variant="destructive" onClick={() => ui.openSheet("kill", { run: run.id, agent: agent.id, label })}>
                Kill…
              </Button>
            </>
          }
        >
          {null}
        </InspectorSection>
      )}
    </>
  );
}
