// An invocation whose outcome is unknown: why entelia cannot tell, the facts, and the decision a person
// records (it ran, with its value; or it did not). A non-repeatable effect is never sent again from here.
import type { Invocation } from "../../api/types";
import { navigate } from "../../lib/route";
import { POLICY_EXPLAINED, policyWord } from "../../lib/status";
import { actions } from "../../store/actions";
import { ui } from "../../store/ui";
import { Toolbar } from "../../components/Toolbar";
import { FactList } from "../../components/Inspector";
import { Button } from "../../components/Button";
import { ActionButton } from "../../components/ActionButton";

export function UnknownDetail({ call, onBack }: { call: Invocation; onBack?: () => void }) {
  const blocked = call.promise === "pending";
  return (
    <>
      <Toolbar title={call.run} subtitle="Unknown outcome" status {...(onBack ? { onBack } : {})} />
      <div className="scroller pad">
        <div className="needs-detail">
          <div className="needs-kind">Unknown outcome</div>
          <h2 className="needs-title">
            Did <code>{call.effect}</code> run?
          </h2>
          <p className="selectable">
            Its worker was lost before it reported, so entelia cannot tell whether the call ran. {policyWord(call.policy)}:{" "}
            {POLICY_EXPLAINED[call.policy] ?? "Its policy does not let entelia decide on its own."}
          </p>
          <p className="secondary">
            {blocked
              ? "The agent waits: it continues with what you decide."
              : "The agent already saw the unknown outcome and went on; your decision is recorded in the journal."}
          </p>
          <div className="needs-facts">
            <FactList
              facts={[
                [
                  "Run",
                  <span className="fact-with-action">
                    {call.run}
                    <Button small onClick={() => navigate({ pane: "runs", id: call.run, view: "calls" })}>
                      Show Run
                    </Button>
                  </span>,
                ],
                ["Agent", call.agent],
                ["Effect", `${call.effect} ${call.version}`],
                ["Policy", policyWord(call.policy)],
                ["Attempts", <span className="num">{call.ep}</span>],
                ["Invocation", <span className="mono selectable">{call.id}</span>],
              ]}
            />
          </div>
          <div className="needs-choices">
            <div className="needs-choice">
              <p>
                <b>It ran</b>Give the value it returned{blocked ? "; the agent continues with it." : "."}
              </p>
              <Button onClick={() => ui.openSheet("decide", { run: call.run, invocation: call.id, effect: call.effect })}>It Ran…</Button>
            </div>
            <div className="needs-choice">
              <p>
                <b>It did not run</b>
                {blocked ? "The call fails and the agent handles the failure." : "The journal records it as failed."}
              </p>
              <ActionButton act={(op) => actions.decide(call.run, call.id, "fail", undefined, op)}>It Did Not Run</ActionButton>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
