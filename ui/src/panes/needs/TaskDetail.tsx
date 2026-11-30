// A person's task (`human:ask`): who asks, the question, the facts, and the answer controls at the bottom.
import type { Task } from "../../api/types";
import { navigate } from "../../lib/route";
import { answerTypeWords, valueLabel } from "../../lib/schema";
import { Toolbar } from "../../components/Toolbar";
import { FactList } from "../../components/Inspector";
import { Button } from "../../components/Button";
import { AnswerControls } from "../../components/AnswerControls";

export function TaskDetail({ task, onBack }: { task: Task; onBack?: () => void }) {
  return (
    <>
      <Toolbar title={task.run} subtitle="Task" status {...(onBack ? { onBack } : {})} />
      <div className="scroller pad">
        <div className="needs-detail">
          <div className="needs-kind">{task.agent === task.run ? "The run asks" : `${task.agent} asks`}</div>
          <h2 className="needs-title selectable">{task.question}</h2>
          <div className="needs-facts">
            <FactList
              facts={[
                [
                  "Run",
                  <span className="fact-with-action">
                    {task.run}
                    <Button small onClick={() => navigate({ pane: "runs", id: task.run })}>
                      Show Run
                    </Button>
                  </span>,
                ],
                ["Agent", task.agent],
                ["Answer", answerTypeWords(task.schema)],
                ["Default", task.default == null ? "None" : valueLabel(task.default)],
              ]}
            />
          </div>
          <div className="needs-answer">
            <AnswerControls task={task} />
          </div>
        </div>
      </div>
    </>
  );
}
