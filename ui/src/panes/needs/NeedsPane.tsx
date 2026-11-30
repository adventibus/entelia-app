// Needs You: people's tasks, unknown outcomes and faulted agents as a queue beside the selected item (Mail).
import { memo, useEffect, useMemo, useState } from "react";
import { clsx } from "clsx";
import { useData } from "../../store/data";
import { navigate, useRoute } from "../../lib/route";
import { itemText, needsItems, type NeedsItem } from "../../lib/needs";
import { useListNavigation } from "../../lib/keyboard";
import { useSizeClass } from "../../lib/media";
import { plural } from "../../lib/time";
import { Toolbar } from "../../components/Toolbar";
import { EmptyState } from "../../components/EmptyState";
import { TaskDetail } from "./TaskDetail";
import { UnknownDetail } from "./UnknownDetail";
import { FaultDetail } from "./FaultDetail";
import "./NeedsPane.css";

const KIND_WORDS: Record<NeedsItem["kind"], string> = { task: "Task", unknown: "Unknown outcome", fault: "Faulted" };

export function NeedsPane() {
  const tasks = useData((s) => s.tasks);
  const unknown = useData((s) => s.unknown);
  const attention = useData((s) => s.attention);
  const route = useRoute();
  const size = useSizeClass();
  const [scrolled, setScrolled] = useState(false);
  const items = useMemo(() => needsItems(tasks, unknown, attention), [tasks, unknown, attention]);
  const ids = useMemo(() => items.map((i) => i.id), [items]);
  const open = (id: string | null) => navigate(id ? { pane: "needs", id } : { pane: "needs" }, true);
  const onKeyDown = useListNavigation(ids, route.id, open);
  const current = items.find((i) => i.id === route.id);
  const narrow = size === "narrow";
  // Like Mail, a wide window opens on the first item rather than an empty detail, once every list arrived.
  const loaded = tasks !== null && unknown !== null && attention !== null;
  const first = items[0]?.id;
  useEffect(() => {
    if (loaded && !narrow && !route.id && first) navigate({ pane: "needs", id: first }, true);
  }, [loaded, narrow, route.id, first]);

  if (!items.length) {
    return (
      <div className="pane">
        <div className="column">
          <Toolbar title="Needs You" sidebarToggle status />
          <EmptyState title={loaded ? "Nothing Needs You" : "Loading…"} />
        </div>
      </div>
    );
  }

  const back = narrow ? { onBack: () => navigate({ pane: "needs" }) } : {};
  return (
    <div className="pane">
      {(!narrow || !route.id) && (
        <div className="column column-list">
          <Toolbar title="Needs You" subtitle={<span className="num">{plural(items.length, "item")}</span>} sidebarToggle scrolled={scrolled} {...(narrow ? { status: true } : {})} />
          <div className="needs-list" role="listbox" aria-label="Needs You" tabIndex={0} onKeyDown={onKeyDown} onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 0)}>
            {items.map((item) => (
              <NeedsRow key={item.id} item={item} selected={item.id === route.id} onOpen={open} />
            ))}
          </div>
        </div>
      )}
      {(!narrow || route.id) && (
        <div className="column">
          {current?.kind === "task" ? (
            <TaskDetail task={current.task} {...back} />
          ) : current?.kind === "unknown" ? (
            <UnknownDetail call={current.call} {...back} />
          ) : current?.kind === "fault" ? (
            <FaultDetail run={current.run} agent={current.agent} fault={current.fault} {...back} />
          ) : (
            <>
              <Toolbar title="" status />
              <EmptyState title={route.id ? "Already Handled" : "Nothing Selected"} />
            </>
          )}
        </div>
      )}
    </div>
  );
}

const NeedsRow = memo(function NeedsRow({ item, selected, onOpen }: { item: NeedsItem; selected: boolean; onOpen: (id: string) => void }) {
  return (
    <div className={clsx("needs-row", selected && "needs-row-selected")} role="option" aria-selected={selected} onClick={() => onOpen(item.id)}>
      <div className="needs-row-line">
        <b className="ellipsis">{item.run}</b>
        <span className={clsx("meta", item.kind === "fault" && "needs-row-fault")}>{KIND_WORDS[item.kind]}</span>
      </div>
      <div className="needs-row-text">{itemText(item)}</div>
    </div>
  );
});
