// A person's open tasks for a run or an agent, each with answer controls from its schema.
import type { Task } from "../../api/types";
import { InspectorSection } from "../../components/Inspector";
import { AnswerControls } from "../../components/AnswerControls";

export function OpenTasks({ tasks }: { tasks: Task[] }) {
  return (
    <>
      {tasks.map((t) => (
        <InspectorSection key={t.id} title="Waiting for an Answer">
          <p className="insp-question selectable">{t.question}</p>
          <AnswerControls task={t} />
        </InspectorSection>
      ))}
    </>
  );
}
