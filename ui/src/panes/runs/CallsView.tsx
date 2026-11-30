// The run's journal: one record per effect promise, with its status, attempts (epochs) and source. Selecting
// one shows it in the inspector.
import type { Invocation } from "../../api/types";
import { Table, type Column } from "../../components/Table";
import { StatusDot } from "../../components/StatusDot";
import { EmptyState } from "../../components/EmptyState";
import { callStatus, policyWord } from "../../lib/status";
import { ui, useUi } from "../../store/ui";

const COLUMNS: Column<Invocation>[] = [
  { key: "effect", title: "Effect", render: (c) => c.effect },
  { key: "id", title: "Invocation", render: (c) => <span className="mono">{c.id}</span>, hideBelow: 760 },
  { key: "policy", title: "Policy", width: "120px", render: (c) => policyWord(c.policy), hideBelow: 1000 },
  { key: "status", title: "Status", width: "130px", render: (c) => <StatusDot status={callStatus(c.status, c.decision)} /> },
  { key: "ep", title: "Attempts", width: "80px", numeric: true, render: (c) => c.ep, hideBelow: 760 },
];

export function CallsView({ calls, onScrolled }: { calls: Invocation[]; onScrolled: (s: boolean) => void }) {
  const selected = useUi((s) => s.selection.call);
  return (
    <Table
      label="Calls"
      rows={calls}
      rowId={(c) => c.id}
      columns={COLUMNS}
      selected={selected}
      onSelect={(call) => ui.select({ call, agentBox: null, promise: null, step: null })}
      onScrolled={onScrolled}
      empty={<EmptyState title="No Calls" />}
    />
  );
}
