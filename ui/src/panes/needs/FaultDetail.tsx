// A faulted agent: its handler raised, or returned a transition the engine refused. Nothing in the agent
// changed. Run Step Again sends CONT (the same state runs again, after a fix is deployed); Terminate… and
// Kill… end it.
import type { Fault } from "../../api/types";
import { navigate } from "../../lib/route";
import { faultSummary } from "../../lib/needs";
import { actions } from "../../store/actions";
import { ui } from "../../store/ui";
import { Toolbar } from "../../components/Toolbar";
import { FactList } from "../../components/Inspector";
import { Button } from "../../components/Button";
import { ActionButton } from "../../components/ActionButton";
import { CodeBlock } from "../../components/CodeBlock";

export function FaultDetail({ run, agent, fault, onBack }: { run: string; agent: string; fault: Fault; onBack?: () => void }) {
  const refused = fault.kind === "invalid";
  return (
    <>
      <Toolbar title={run} subtitle={refused ? "Transition refused" : "Faulted"} status {...(onBack ? { onBack } : {})} />
      <div className="scroller pad">
        <div className="needs-detail">
          <div className="needs-kind">{refused ? "Transition refused" : "Faulted"}</div>
          <h2 className="needs-title selectable">{faultSummary(fault.reason)}</h2>
          <p className="secondary">
            {refused
              ? "The agent returned a transition its declaration or its promises do not allow. "
              : "The agent's handler raised an error. "}
            Nothing in the agent changed: it stays in its state until you run the step again or end it.
          </p>
          <div className="needs-facts">
            <FactList
              facts={[
                [
                  "Run",
                  <span className="fact-with-action">
                    {run}
                    <Button small onClick={() => navigate({ pane: "runs", id: run })}>
                      Show Run
                    </Button>
                  </span>,
                ],
                ["Agent", agent],
                ["Step", <span className="num">{fault.step}</span>],
                ["Attempt", <span className="num">{fault.ep}</span>],
              ]}
            />
          </div>
          <CodeBlock>{fault.reason}</CodeBlock>
          <div className="needs-choices">
            <div className="needs-choice">
              <p>
                <b>Run the step again</b>After fixing the cause, the same state runs once more.
              </p>
              <ActionButton variant="prominent" act={(op) => actions.signal(run, agent, "CONT", undefined, op)}>
                Run Step Again
              </ActionButton>
            </div>
            <div className="needs-choice">
              <p>
                <b>End it</b>The agent and its children stop; its parent sees it cancelled.
              </p>
              <Button variant="destructive" onClick={() => ui.openSheet("terminate", { run, agent, label: agent })}>
                Terminate…
              </Button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
