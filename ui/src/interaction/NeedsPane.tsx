// "Needs you": every question of the person's sessions, the open ones first.
import { Page } from "../shell/Page";
import { formatRoute } from "../lib/route";
import { askingIt, conversationOf } from "../lib/asking";
import { useApp } from "../store/state";
import { PromptCard } from "./PromptCard";

export function NeedsPane() {
  const prompts = useApp((s) => s.prompts);
  const state = useApp();
  const pending = prompts.filter((p) => p.status === "pending");
  const settled = prompts.filter((p) => p.status === "resolved" || (p.status === "withdrawn" && state.actions[p.prompt] !== undefined)).reverse();
  return (
    <Page title="Needs you">
      <div className="column">
        {pending.length === 0 && <p className="empty">Nothing needs you. Questions and approvals appear here while an agent works.</p>}
        {pending.map((p) => {
          const c = conversationOf(state, p);
          return (
            <div key={p.prompt} className="needs-item">
              {c && (
                <a className="needs-from ellipsis" href={formatRoute({ pane: "chat", key: c.key })}>
                  {c.title ?? "Conversation"}
                </a>
              )}
              {!c && askingIt(state, p).length > 1 && <p className="meta">Several of your conversations ask this. Each answer goes to one of them.</p>}
              {askingIt(state, p).length === 0 && state.homeless.includes(p.prompt) && <p className="meta">No conversation at work was found for this question. Its work may have been stopped.</p>}
              <PromptCard p={p} />
            </div>
          );
        })}
        {settled.length > 0 && (
          <>
            <h2 className="section-title">Answered</h2>
            {settled.map((p) => (
              <PromptCard key={p.prompt} p={p} />
            ))}
          </>
        )}
      </div>
    </Page>
  );
}
