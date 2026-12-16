// "Needs you": every question of the person's sessions, the open ones first.
import { Page } from "../shell/Page";
import { formatRoute } from "../lib/route";
import { conversationOf } from "../lib/prompts";
import { FATE } from "../lib/effects";
import { needing, useApp } from "../store/state";
import { EffectCard } from "./EffectCard";
import { PromptCard } from "./PromptCard";

export function NeedsPane() {
  const prompts = useApp((s) => s.prompts);
  const state = useApp();
  const pending = prompts.filter((p) => p.status === "pending");
  const settled = prompts.filter((p) => p.status === "resolved" || p.status === "uncertain" || (p.status === "withdrawn" && state.actions[p.prompt] !== undefined)).reverse();
  return (
    <Page title="Needs you">
      <div className="column">
        {needing(state) === 0 && <p className="empty">Nothing needs you. Questions and approvals appear here while an agent works.</p>}
        {pending.map((p) => {
          const c = conversationOf(state, p);
          return (
            <div key={p.prompt} className="needs-item">
              {c && (
                <a className="needs-from ellipsis" href={formatRoute({ pane: "chat", key: c.key })}>
                  {c.title ?? "Conversation"}
                </a>
              )}
              {p.conversation === null && <p className="meta">Asked in your session, by work that belongs to no conversation.</p>}
              <PromptCard p={p} />
            </div>
          );
        })}
        {state.effects.length > 0 && <h2 className="section-title">Actions that may or may not have happened</h2>}
        {[...state.effects].sort((a, b) => Number(b.resolvable) - Number(a.resolvable)).map((e) => {
          const c = e.conversation !== null ? state.conversations[`${e.session}/${e.conversation}`] : undefined;
          return (
            <div key={e.call_id} className="needs-item">
              {c && (
                <a className="needs-from ellipsis" href={formatRoute({ pane: "chat", key: c.key })}>
                  {c.title ?? "Conversation"}
                </a>
              )}
              <EffectCard e={e} />
            </div>
          );
        })}
        {state.abandoned.length > 0 && (
          <section aria-label="Done before the restore">
            <h2 className="section-title">Done before the restore</h2>
            <p className="prompt-text">The system was restored to an earlier state and no longer knows of these actions. What they did outside is still there: nothing was undone, and nothing is repeated.</p>
            <ul className="rows">
              {state.abandoned.map((a) => (
                <li key={a.call_id} className="row">
                  <span className="row-name ellipsis">
                    <code>{a.op}</code> <span className="meta">{a.call_id.slice(0, 12)}</span>
                  </span>
                  <span className="row-state">
                    {FATE[a.effect] ?? FATE.unknown}
                    {a.intent === "unknown" && " Whether the system still knows of it could not be found out."}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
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
