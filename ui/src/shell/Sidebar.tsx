import { clsx } from "clsx";
import { useEffect, useRef } from "react";
import { Button } from "../components/Button";
import { Icon, type IconName } from "../components/Icon";
import { conversationOf } from "../lib/asking";
import { formatRoute, go, useRoute, type Route } from "../lib/route";
import { core } from "../store/core";
import { open, useApp, working, type Conversation } from "../store/state";

/** Newest first. Ids come from the Engine's rights, which only count up (`alloc.<right>.…`). */
export function byNewest(a: Conversation, b: Conversation): number {
  const n = (c: Conversation) => (c.id ?? "").split(".").map(Number).filter(Number.isFinite);
  const [x, y] = [n(a), n(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0);
  return a.key < b.key ? 1 : -1;
}

function NavLink({ to, icon, children, count }: { to: Route; icon: IconName; children: string; count?: number }) {
  const at = useRoute();
  const current = at.pane === to.pane;
  return (
    <a className="nav" href={formatRoute(to)} aria-current={current ? "page" : undefined}>
      <Icon name={icon} />
      <span>{children}</span>
      {count ? (
        <span className="count num">
          {count}
          <span className="visually-hidden"> waiting</span>
        </span>
      ) : null}
    </a>
  );
}

function Item({ c, current, asks }: { c: Conversation; current: boolean; asks: boolean }) {
  const state = useApp();
  const ref = useRef<HTMLAnchorElement>(null);
  const untitled = c.title === null && !c.empty;
  const ready = state.session !== null;
  useEffect(() => {
    if (!untitled || !ready || !ref.current) return;
    if (typeof IntersectionObserver === "undefined") return void core.title(c.key);
    const o = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && void core.title(c.key));
    o.observe(ref.current);
    return () => o.disconnect();
  }, [c.key, untitled, ready]);
  const over = !open(state, c);
  const word = asks ? "asks you" : working(c) && !over ? "at work" : over ? "ended" : "";
  return (
    <a ref={ref} className={clsx("conv", over && "conv-over")} href={formatRoute({ pane: "chat", key: c.key })} aria-current={current ? "page" : undefined}>
      <span className="conv-title ellipsis">{c.title ?? (c.empty ? "Nothing sent yet" : "…")}</span>
      {word && <span className={clsx("conv-state", asks && "conv-asks")}>{word}</span>}
    </a>
  );
}

export function Sidebar() {
  const state = useApp();
  const route = useRoute();
  const pending = state.prompts.filter((p) => p.status === "pending");
  const asking = new Set(pending.map((p) => conversationOf(state, p)?.key));
  const list = Object.values(state.conversations).sort(byNewest);
  return (
    <div className="side">
      <div className="side-top">
        <span className="wordmark">Entelia</span>
        <Button onClick={() => go({ pane: "new" })}>
          <Icon name="compose" size={14} />
          New
        </Button>
      </div>
      <nav aria-label="Main" className="side-nav">
        <NavLink to={{ pane: "needs" }} icon="needs" count={pending.length}>
          Needs you
        </NavLink>
        <NavLink to={{ pane: "files", path: "" }} icon="folder">
          Files
        </NavLink>
        <NavLink to={{ pane: "skills" }} icon="skill">
          Skills
        </NavLink>
        <NavLink to={{ pane: "settings" }} icon="settings">
          Settings
        </NavLink>
      </nav>
      <h2 className="side-head">Conversations</h2>
      <nav aria-label="Conversations" className="side-list">
        {list.map((c) => (
          <Item key={c.key} c={c} current={route.pane === "chat" && route.key === c.key} asks={asking.has(c.key)} />
        ))}
        {!state.listed && !state.sessionError && (
          <p className="side-note" role="status">
            {state.session ? "Reading your conversations…" : "Starting your session…"}
          </p>
        )}
        {state.listed && list.length === 0 && !state.listError && <p className="side-note">None yet.</p>}
        {(state.listError ?? state.sessionError) && (
          <div className="side-note" role="alert">
            {state.listError ?? state.sessionError}
            <Button small onClick={() => void (state.sessionError ? core.enterSession() : core.list(true))}>
              Try again
            </Button>
          </div>
        )}
      </nav>
      <div className="side-foot ellipsis">{state.me?.principal}</div>
    </div>
  );
}
