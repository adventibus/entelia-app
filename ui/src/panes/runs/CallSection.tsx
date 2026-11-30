// One journal record: the effect, its policy and attempts, where its outcome came from (a report, the
// provider's reconciliation, or a person's decision), its arguments and result. An unknown outcome offers
// the decision: record it as done (with the value it returned) or as failed. Nothing is sent again.
import type { Invocation } from "../../api/types";
import { ui } from "../../store/ui";
import { actions } from "../../store/actions";
import { formatRoute } from "../../lib/route";
import { POLICY_EXPLAINED, callStatus, policyWord, promiseStatus } from "../../lib/status";
import { pretty } from "../../lib/json";
import { InspectorSection, FactList } from "../../components/Inspector";
import { StatusDot } from "../../components/StatusDot";
import { Disclosure } from "../../components/Disclosure";
import { CodeBlock } from "../../components/CodeBlock";
import { Button } from "../../components/Button";
import { ActionButton } from "../../components/ActionButton";
import { ValueView } from "../../components/ValueView";

const SOURCE: Record<string, string> = { report: "Its worker's report", reconcile: "The provider's reconciliation" };

export function CallSection({ call }: { call: Invocation }) {
  const unknown = call.status === "unknown";
  return (
    <>
      <InspectorSection title="Call">
        <p className="insp-title ellipsis">{call.effect}</p>
        <FactList
          facts={[
            ["Status", <StatusDot status={callStatus(call.status, call.decision)} />],
            ["Promise", <StatusDot status={promiseStatus(call.promise)} />],
            ["Effect", <a href={formatRoute({ pane: "effects", id: `${call.effect}@${call.version}` })}>{`${call.effect} ${call.version}`}</a>],
            ["Agent", call.agent],
            ["Policy", policyWord(call.policy)],
            ["Attempts", <span className="num">{call.ep}</span>],
            ["Outcome from", call.decision ? `A person's decision (${call.decision})` : call.source ? (SOURCE[call.source] ?? call.source) : "—"],
            ["Key", <span className="mono selectable">{call.id}</span>],
          ]}
        />
      </InspectorSection>
      {call.error && (
        <InspectorSection title="Error">
          <p className="selectable">{call.error.message ?? call.error.class}</p>
        </InspectorSection>
      )}
      {unknown && (
        <InspectorSection
          title="Outcome Unknown"
          actions={
            <>
              <Button onClick={() => ui.openSheet("decide", { run: call.run, invocation: call.id, effect: call.effect })}>It Ran…</Button>
              <ActionButton act={(op) => actions.decide(call.run, call.id, "fail", undefined, op)}>It Did Not Run</ActionButton>
            </>
          }
        >
          <p className="secondary">
            Its worker was lost before it reported, so entelia cannot tell whether {call.effect} ran. {POLICY_EXPLAINED[call.policy] ?? ""}
          </p>
          <p className="secondary">
            {call.promise === "pending"
              ? "The agent waits for this decision."
              : "The agent already saw the unknown outcome; a decision only records what happened."}
          </p>
        </InspectorSection>
      )}
      {call.result && (
        <InspectorSection title="Result">
          <ValueView value={call.result} />
        </InspectorSection>
      )}
      <InspectorSection>
        <Disclosure label="Arguments">
          <CodeBlock>{pretty(call.args)}</CodeBlock>
        </Disclosure>
      </InspectorSection>
    </>
  );
}
