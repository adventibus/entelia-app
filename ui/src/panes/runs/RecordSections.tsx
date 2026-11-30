// A promise (what it is, the transition that created it, its resolution, the join that took it, its value)
// and a timeline event (its words and its detail), for the run's inspector.
import type { ReactNode } from "react";
import type { EngineEvent, PromiseRecord } from "../../api/types";
import { ui } from "../../store/ui";
import { navigate } from "../../lib/route";
import { callStatus, promiseStatus } from "../../lib/status";
import { promiseWhat } from "../../lib/promises";
import { describeEvent, eventAgent } from "../../lib/events";
import { clock } from "../../lib/time";
import { pretty } from "../../lib/json";
import { InspectorSection, FactList } from "../../components/Inspector";
import { StatusDot } from "../../components/StatusDot";
import { Disclosure } from "../../components/Disclosure";
import { CodeBlock } from "../../components/CodeBlock";
import { Button } from "../../components/Button";
import { ValueView } from "../../components/ValueView";

const KIND: Record<string, string> = { effect: "Effect", child: "Child agent", timer: "Timer" };

export function PromiseSection({ promise: p }: { promise: PromiseRecord }) {
  const run = p.id.split("/")[0] ?? "";
  return (
    <>
      <InspectorSection
        title="Promise"
        actions={
          p.kind === "child" && p.child ? (
            <Button
              onClick={() => {
                navigate({ pane: "runs", id: run }, true);
                ui.select({ agentBox: p.child, promise: null });
              }}
            >
              Show Agent
            </Button>
          ) : p.kind === "effect" ? (
            <Button
              onClick={() => {
                navigate({ pane: "runs", id: run, view: "calls" }, true);
                ui.select({ call: p.id, promise: null });
              }}
            >
              Show Call
            </Button>
          ) : undefined
        }
      >
        <p className="insp-title ellipsis mono" title={p.id}>
          {p.id}
        </p>
        <FactList
          facts={[
            ["Kind", KIND[p.kind] ?? p.kind],
            ["What", promiseWhat(p)],
            ["Owner", p.owner],
            ["Label", p.label],
            ["Created in", `${p.created.state}, step ${p.created.step} (item ${p.created.n})`],
            ["Status", <StatusDot status={promiseStatus(p.status)} />],
            ["Resolved at", p.status === "pending" ? "—" : <span className="num">{`event ${p.rs}`}</span>],
            ["Joined", p.joined === null ? "No" : <span className="num">{`Step ${p.joined}`}</span>],
            ...(p.invocation ? ([["Journal", <StatusDot status={callStatus(p.invocation.st, p.invocation.dec)} />]] as [string, ReactNode][]) : []),
          ]}
        />
      </InspectorSection>
      {p.status !== "pending" && p.status !== "fail" && (
        <InspectorSection title="Value">
          <ValueView value={p.value} />
        </InspectorSection>
      )}
      {p.error != null && (
        <InspectorSection title="Error">
          <CodeBlock>{pretty(p.error)}</CodeBlock>
        </InspectorSection>
      )}
      <InspectorSection>
        <Disclosure label={p.kind === "timer" ? "Seconds" : p.kind === "child" ? "Input" : "Arguments"}>
          <CodeBlock>{pretty(p.args)}</CodeBlock>
        </Disclosure>
      </InspectorSection>
    </>
  );
}

export function StepSection({ event }: { event: EngineEvent }) {
  const words = describeEvent(event);
  return (
    <>
      <InspectorSection title="Event">
        <p className="insp-title">{words.title}</p>
        {words.detail && <p className="secondary selectable">{words.detail}</p>}
        <FactList
          facts={[
            ["Kind", <span className="mono">{event.kind}</span>],
            ["Agent", eventAgent(event)],
            ["Time", clock(event.at)],
            ["Sequence", <span className="num">{event.seq}</span>],
          ]}
        />
      </InspectorSection>
      <InspectorSection title="Detail">
        <CodeBlock>{pretty(event.detail)}</CodeBlock>
      </InspectorSection>
    </>
  );
}
