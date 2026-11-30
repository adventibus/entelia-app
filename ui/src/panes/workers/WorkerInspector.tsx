// The selected worker: its command and process, what it serves, its live logs, its sessions, and
// Start / Restart / Stop (the engine asks first).
import type { ReactNode } from "react";
import { workerStatus, type WorkerRow } from "../../lib/workers";
import { useData } from "../../store/data";
import { actions } from "../../store/actions";
import { ui } from "../../store/ui";
import { formatRoute } from "../../lib/route";
import { clock } from "../../lib/time";
import { Inspector, InspectorSection, FactList, InspectorEmpty } from "../../components/Inspector";
import { StatusDot } from "../../components/StatusDot";
import { Button } from "../../components/Button";
import { LogView } from "../../components/LogView";

const EMPTY: string[] = [];

export function WorkerInspector({ row, managed, configurable }: { row: WorkerRow | null; managed: boolean; configurable: boolean }) {
  const logs = useData((s) => (row ? s.logs[row.name] : undefined)) ?? EMPTY;
  if (!row) {
    return (
      <Inspector label="Inspector">
        <InspectorEmpty>Select a worker to see its process, logs and what it serves.</InspectorEmpty>
      </Inspector>
    );
  }
  const p = row.process;
  const agents = [...new Set(row.sessions.flatMap((s) => s.agents))];
  const effects = [...new Set(row.sessions.flatMap((s) => s.effects))];
  const running = p?.status === "running";
  const engine = row.kind === "engine";
  const facts: [ReactNode, ReactNode][] = [["Status", <StatusDot status={workerStatus(row)} />]];
  if (row.language) facts.push(["Language", row.language]);
  if (p) {
    facts.push(["PID", <span className="num">{p.pid ?? "—"}</span>], ["Started", clock(p.started)], ["Restarts", <span className="num">{p.restarts}</span>]);
    if (p.exit_code != null) facts.push(["Exit code", <span className="num">{p.exit_code}</span>]);
  }
  if (row.sessions.length) facts.push(["Heartbeat", `${Math.round(Math.min(...row.sessions.map((s) => s.last_beat)))} s ago`]);
  return (
    <Inspector label="Inspector">
      <InspectorSection
        title={engine ? "Engine" : "Worker"}
        actions={
          p && managed ? (
            <>
              {!running && <Button onClick={() => void actions.process(row.name, "start")}>Start</Button>}
              {running && <Button onClick={() => void actions.process(row.name, "restart")}>Restart</Button>}
              {running &&
                (engine ? (
                  <Button variant="destructive" onClick={() => ui.openSheet("stopEngine", { name: row.name })}>
                    Stop…
                  </Button>
                ) : (
                  <Button onClick={() => void actions.process(row.name, "stop")}>Stop</Button>
                ))}
              {configurable && !engine && (
                <Button variant="destructive" onClick={() => ui.openSheet("removeWorker", { name: row.name })}>
                  Remove…
                </Button>
              )}
            </>
          ) : undefined
        }
      >
        <p className="insp-title">{row.name}</p>
        <FactList facts={facts} />
      </InspectorSection>
      {p && (
        <InspectorSection title="Command">
          <code className="insp-command selectable">{p.command}</code>
        </InspectorSection>
      )}
      {(agents.length > 0 || effects.length > 0) && (
        <InspectorSection title="Serves">
          <ul className="insp-list">
            {agents.map((a) => (
              <li key={a}>
                <a href={formatRoute({ pane: "agents", id: a })}>{a}</a>
              </li>
            ))}
            {effects.map((e) => (
              <li key={e}>
                <a href={formatRoute({ pane: "effects", id: e })}>{e}</a>
              </li>
            ))}
          </ul>
        </InspectorSection>
      )}
      {p && managed && (
        <InspectorSection title="Logs">
          <LogView lines={logs} />
        </InspectorSection>
      )}
      {row.sessions.length > 0 && (
        <InspectorSection title="Sessions">
          <ul className="insp-list">
            {row.sessions.map((s) => (
              <li key={s.session} className="insp-session">
                <span className="mono ellipsis selectable">{s.session.slice(0, 12)}</span>
                <span className="secondary">since {clock(s.started)}</span>
              </li>
            ))}
          </ul>
        </InspectorSection>
      )}
    </Inspector>
  );
}
