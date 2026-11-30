// The run's timeline: commits and life changes in order, per agent if the person filters; bookkeeping
// (leases, activations) only when asked for. Selecting an event shows it in the inspector.
import { useMemo, useState } from "react";
import type { EngineEvent, RunDetail } from "../../api/types";
import { describeEvent, eventAgent, isChange, isTrouble } from "../../lib/events";
import { clock } from "../../lib/time";
import { STEPS_MAX } from "../../store/load";
import { ui, useUi } from "../../store/ui";
import { Table, type Column } from "../../components/Table";
import { EmptyState } from "../../components/EmptyState";
import { PopUpButton } from "../../components/PopUpButton";
import "./RunViews.css";

const ALL = "\u0000all";

const COLUMNS: Column<EngineEvent>[] = [
  { key: "time", title: "Time", width: "150px", render: (e) => <span className="num">{clock(e.at)}</span>, hideBelow: 760 },
  { key: "agent", title: "Agent", width: "28%", render: (e) => eventAgent(e) },
  {
    key: "event",
    title: "Event",
    width: "24%",
    render: (e) => <span className={isTrouble(e) ? "view-trouble" : undefined}>{describeEvent(e).title}</span>,
  },
  { key: "detail", title: "Detail", render: (e) => <span className="secondary">{describeEvent(e).detail}</span>, hideBelow: 760 },
];

export function TimelineView({ run, steps, complete, onScrolled }: { run: RunDetail; steps: EngineEvent[]; complete: boolean; onScrolled: (s: boolean) => void }) {
  const [agent, setAgent] = useState(ALL);
  const [every, setEvery] = useState("changes");
  const selected = useUi((s) => s.selection.step);
  const rows = useMemo(() => steps.filter((e) => (every === "all" || isChange(e)) && (agent === ALL || eventAgent(e) === agent)), [steps, agent, every]);
  const agents = [{ value: ALL, label: "All Agents" }, ...run.agents.map((a) => ({ value: a.id, label: a.id }))];
  return (
    <>
      <div className="view-filters">
        <PopUpButton label="Agent" value={agent} options={agents} onChange={setAgent} />
        <PopUpButton
          label="Events"
          value={every}
          options={[
            { value: "changes", label: "Changes" },
            { value: "all", label: "Every Event" },
          ]}
          onChange={setEvery}
        />
        {!complete && <span className="secondary">Only the first {STEPS_MAX.toLocaleString("en-US")} events and the newest are shown.</span>}
      </div>
      <Table
        label="Timeline"
        rows={rows}
        rowId={(e) => String(e.seq)}
        columns={COLUMNS}
        selected={selected === null ? null : String(selected)}
        onSelect={(seq) => ui.select({ step: seq === null ? null : Number(seq), agentBox: null, call: null, promise: null })}
        onScrolled={onScrolled}
        empty={<EmptyState title="No Events" />}
      />
    </>
  );
}
