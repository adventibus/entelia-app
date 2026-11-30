// ⌘K: jump to a page, a run, something that needs you, an agent or a worker, or run a command. It opens
// from the keyboard hundreds of times a day, so it never animates.
import { Dialog } from "@base-ui/react/dialog";
import { Command } from "cmdk";
import { useMemo } from "react";
import { useData } from "../store/data";
import { ui, useUi } from "../store/ui";
import { actions } from "../store/actions";
import { refreshNow } from "../store/sync";
import { navigate, useRoute, type Pane } from "../lib/route";
import { runStatus } from "../lib/status";
import { itemText, needsItems } from "../lib/needs";
import { mergeWorkers } from "../lib/workers";
import "./CommandMenu.css";

const PAGES: { pane: Pane; label: string }[] = [
  { pane: "runs", label: "Runs" },
  { pane: "needs", label: "Needs You" },
  { pane: "agents", label: "Agents" },
  { pane: "effects", label: "Effects" },
  { pane: "workers", label: "Workers" },
  { pane: "workspaces", label: "Workspaces" },
  { pane: "settings", label: "Settings" },
];

export function CommandMenu() {
  const open = useUi((s) => s.commandOpen);
  const close = () => useUi.setState({ commandOpen: false });
  return (
    <Dialog.Root open={open} onOpenChange={(next) => useUi.setState({ commandOpen: next })}>
      <Dialog.Portal>
        <Dialog.Backdrop className="command-backdrop" />
        <Dialog.Popup className="command" aria-label="Command menu">
          <Dialog.Title className="visually-hidden">Command Menu</Dialog.Title>
          {open && <CommandList close={close} />}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function CommandList({ close }: { close: () => void }) {
  const runs = useData((s) => s.runs);
  const tasks = useData((s) => s.tasks);
  const unknown = useData((s) => s.unknown);
  const attention = useData((s) => s.attention);
  const agents = useData((s) => s.agents);
  const workers = useData((s) => s.workers);
  const processes = useData((s) => s.processes);
  const caps = useData((s) => s.caps);
  const route = useRoute();
  const recent = useMemo(() => (runs ?? []).slice(0, 200), [runs]);
  const needs = useMemo(() => needsItems(tasks, unknown, attention), [tasks, unknown, attention]);
  const workerRows = useMemo(() => mergeWorkers(processes ?? [], workers ?? []), [processes, workers]);
  const agentNames = useMemo(() => [...new Set((agents ?? []).map((a) => a.name))].sort(), [agents]);
  const go = (pane: Pane, id?: string) => {
    close();
    navigate(id ? { pane, id } : { pane });
  };
  const run = (fn: () => void) => () => {
    close();
    fn();
  };
  const runOpen = route.pane === "runs" && route.id;
  const canAddWorker = Boolean(caps?.capabilities.process_management && caps.capabilities.runtime_config);

  return (
    <Command label="Command menu" loop>
      <Command.Input className="command-input" placeholder="Search runs, agents, workers and commands" autoFocus />
      <Command.List className="command-list">
        <Command.Empty className="command-empty">No results</Command.Empty>
        <Command.Group heading="Go To">
          {PAGES.filter((p) => p.pane !== "workspaces" || caps?.capabilities.workspace_management).map((p) => (
            <Command.Item key={p.pane} value={`go ${p.label}`} onSelect={() => go(p.pane)}>
              {p.label}
            </Command.Item>
          ))}
        </Command.Group>
        <Command.Group heading="Commands">
          <Command.Item value="New Run…" onSelect={run(() => ui.openSheet("newRun"))}>
            New Run…
          </Command.Item>
          <Command.Item value="Toggle Sidebar" onSelect={run(ui.toggleSidebar)}>
            Toggle Sidebar
          </Command.Item>
          <Command.Item value="Toggle Inspector" onSelect={run(ui.toggleInspector)}>
            Toggle Inspector
          </Command.Item>
          {canAddWorker && (
            <Command.Item value="Add Worker…" onSelect={run(() => ui.openSheet("addWorker"))}>
              Add Worker…
            </Command.Item>
          )}
          {runOpen && (
            <Command.Item value="Copy Run ID" onSelect={run(() => void navigator.clipboard?.writeText(route.id ?? "").then(() => ui.say("Run ID copied")))}>
              Copy Run ID
            </Command.Item>
          )}
          <Command.Item value="Refresh" onSelect={run(() => void refreshNow())}>
            Refresh
          </Command.Item>
        </Command.Group>
        {recent.length > 0 && (
          <Command.Group heading="Runs">
            {recent.map((r) => (
              <Command.Item key={r.id} value={`run ${r.id} ${r.agent}`} onSelect={() => go("runs", r.id)}>
                <span className="ellipsis">{r.id}</span>
                <span className="command-detail">
                  {r.agent} · {runStatus(r).word}
                </span>
              </Command.Item>
            ))}
          </Command.Group>
        )}
        {needs.length > 0 && (
          <Command.Group heading="Needs You">
            {needs.map((item) => (
              <Command.Item key={item.id} value={`needs ${item.id} ${itemText(item)}`} onSelect={() => go("needs", item.id)}>
                <span className="ellipsis">{itemText(item)}</span>
                <span className="command-detail">{item.run}</span>
              </Command.Item>
            ))}
          </Command.Group>
        )}
        {agentNames.length > 0 && (
          <Command.Group heading="Agents">
            {agentNames.map((name) => (
              <Command.Item key={name} value={`agent ${name}`} onSelect={() => go("agents", name)}>
                {name}
              </Command.Item>
            ))}
          </Command.Group>
        )}
        {workerRows.length > 0 && (
          <Command.Group heading="Workers">
            {workerRows.map((w) => (
              <Command.Item key={w.name} value={`worker ${w.name}`} onSelect={() => go("workers", w.name)}>
                {w.name}
              </Command.Item>
            ))}
          </Command.Group>
        )}
      </Command.List>
    </Command>
  );
}
