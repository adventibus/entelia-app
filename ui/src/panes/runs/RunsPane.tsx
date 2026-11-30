// Runs: the run list, the open run and the inspector (Mail's three panes). In narrow windows the list and
// the run share one column.
import { useEffect, useState } from "react";
import { useData } from "../../store/data";
import { ui } from "../../store/ui";
import { useRoute } from "../../lib/route";
import { useSizeClass } from "../../lib/media";
import { plural } from "../../lib/time";
import { KEY_NEW } from "../../lib/keyboard";
import { Toolbar } from "../../components/Toolbar";
import { IconButton } from "../../components/IconButton";
import { EmptyState } from "../../components/EmptyState";
import { RunList } from "./RunList";
import { RunView } from "./RunView";
import { RunInspector } from "./RunInspector";

export function RunsPane() {
  const route = useRoute();
  const size = useSizeClass();
  const count = useData((s) => s.runs?.length);
  // The list holds the newest page; the engine has more.
  const more = useData((s) => s.runsTruncated);
  const [scrolled, setScrolled] = useState(false);
  const narrow = size === "narrow";
  const showList = !narrow || !route.id;
  const showRun = !narrow || Boolean(route.id);

  useEffect(() => {
    ui.select({ call: null, agentBox: null, promise: null, step: null, file: null });
  }, [route.id]);

  return (
    <div className="pane">
      {showList && (
        <div className="column column-list">
          <Toolbar
            title="Runs"
            subtitle={count !== undefined ? <span className="num">{more ? `Newest ${count} runs` : plural(count, "run")}</span> : undefined}
            sidebarToggle
            scrolled={scrolled}
            {...(narrow ? { status: true } : {})}
            trailing={<IconButton icon="plus" label="New Run…" shortcut={KEY_NEW} onClick={() => ui.openSheet("newRun")} />}
          />
          <RunList onScrolled={setScrolled} />
        </div>
      )}
      {showRun &&
        (route.id ? (
          <RunView id={route.id} view={route.view ?? "graph"} />
        ) : (
          <div className="column">
            <Toolbar title="" status />
            <EmptyState title="No Run Selected" />
          </div>
        ))}
      {route.id && <RunInspector id={route.id} />}
    </div>
  );
}
