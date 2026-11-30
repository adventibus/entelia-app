// The run list (Mail's message list): two-line rows grouped by the engine's status (Needs You, Running,
// Paused, Finished); a search field; virtualised. ↑/↓ move the selection and open the run.
import { clsx } from "clsx";
import { memo, useEffect, useMemo, useRef } from "react";
import { GroupedVirtuoso, type GroupedVirtuosoHandle } from "react-virtuoso";
import type { RunSummary } from "../../api/types";
import { useData } from "../../store/data";
import { ui, useUi } from "../../store/ui";
import { navigate, useRoute } from "../../lib/route";
import { KEY_NEW, useListNavigation } from "../../lib/keyboard";
import { RUN_GROUPS, runGroup, runStatus } from "../../lib/status";
import { relative } from "../../lib/time";
import { StatusDot } from "../../components/StatusDot";
import { SearchField } from "../../components/SearchField";
import { EmptyState } from "../../components/EmptyState";
import "./RunList.css";

function matches(run: RunSummary, query: string) {
  if (!query) return true;
  const q = query.toLowerCase();
  return [run.id, run.agent, runStatus(run).word].some((s) => s.toLowerCase().includes(q));
}

export function RunList({ onScrolled }: { onScrolled: (s: boolean) => void }) {
  const runs = useData((s) => s.runs);
  const query = useUi((s) => s.search.runs) ?? "";
  const route = useRoute();
  const list = useRef<GroupedVirtuosoHandle>(null);

  const { groups, counts, flat } = useMemo(() => {
    const visible = (runs ?? []).filter((r) => matches(r, query));
    const groups = RUN_GROUPS.map((g) => ({ ...g, runs: visible.filter((r) => runGroup(r) === g.id) })).filter((g) => g.runs.length);
    return { groups, counts: groups.map((g) => g.runs.length), flat: groups.flatMap((g) => g.runs) };
  }, [runs, query]);
  const ids = useMemo(() => flat.map((r) => r.id), [flat]);
  const open = (id: string | null) => navigate(id ? { pane: "runs", id, ...(route.view ? { view: route.view } : {}) } : { pane: "runs" }, true);
  const onKeyDown = useListNavigation(ids, route.id, open);

  useEffect(() => {
    const index = route.id ? ids.indexOf(route.id) : -1;
    if (index >= 0) list.current?.scrollIntoView({ index, behavior: "auto" });
    // Only a new selection scrolls the list; polls do not.
  }, [route.id]);

  return (
    <div className="run-list">
      <div className="run-list-search">
        <SearchField value={query} onChange={(v) => ui.setSearch("runs", v)} placeholder="Search Runs" />
      </div>
      {runs && !flat.length ? (
        <EmptyState title={query ? "No Results" : "No Runs"}>{!query && `Start one with New Run… (${KEY_NEW}).`}</EmptyState>
      ) : (
        <div className="run-list-body" tabIndex={0} role="listbox" aria-label="Runs" onKeyDown={onKeyDown}>
          <GroupedVirtuoso
            ref={list}
            groupCounts={counts}
            onScroll={(e) => onScrolled((e.currentTarget as HTMLElement).scrollTop > 0)}
            groupContent={(i) => (
              <div className="run-group">
                <span>{groups[i]?.title}</span>
                <span className="num">{groups[i]?.runs.length}</span>
              </div>
            )}
            itemContent={(i) => {
              const run = flat[i];
              return run ? <RunRow run={run} selected={run.id === route.id} onOpen={open} /> : null;
            }}
            computeItemKey={(i) => flat[i]?.id ?? i}
          />
        </div>
      )}
    </div>
  );
}

const RunRow = memo(function RunRow({ run, selected, onOpen }: { run: RunSummary; selected: boolean; onOpen: (id: string) => void }) {
  const status = runStatus(run);
  return (
    <div className={clsx("run-row", selected && "run-row-selected")} role="option" aria-selected={selected} onClick={() => onOpen(run.id)}>
      <div className="run-row-line">
        <b className="ellipsis">{run.id}</b>
        <span className="run-row-step num secondary">{relative(run.updated)}</span>
      </div>
      <div className="run-row-line meta">
        <span className="ellipsis">{run.agent}</span>
        <StatusDot status={status} />
      </div>
    </div>
  );
});
