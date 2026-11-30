// Every promise of the run, grouped by owner and label: what it is, the transition that created it, its
// resolution and whether a join took it. Selecting one shows it (value, error, journal) in the inspector.
import { useMemo, useState } from "react";
import type { PromiseRecord } from "../../api/types";
import { groupPromises, promiseOrigin, promiseWhat, type PromiseGroup } from "../../lib/promises";
import { promiseStatus } from "../../lib/status";
import { plural } from "../../lib/time";
import { ui, useUi } from "../../store/ui";
import { Table, type Column } from "../../components/Table";
import { StatusDot } from "../../components/StatusDot";
import { EmptyState } from "../../components/EmptyState";
import { PopUpButton } from "../../components/PopUpButton";
import "./RunViews.css";

type Row = { group: PromiseGroup; promise: null } | { group: PromiseGroup; promise: PromiseRecord };

const rowId = (r: Row) => (r.promise ? r.promise.id : `label:${r.group.key}`);

const COLUMNS: Column<Row>[] = [
  {
    key: "id",
    title: "Promise",
    width: "26%",
    render: (r) =>
      r.promise ? (
        <span className="mono">{r.promise.id}</span>
      ) : (
        <span className="label-group">
          {r.group.label} <span className="secondary">· {r.group.owner}</span>
        </span>
      ),
  },
  { key: "what", title: "What", render: (r) => (r.promise ? promiseWhat(r.promise) : <span className="secondary num">{`${plural(r.group.promises.length, "promise")} · ${r.group.open} open`}</span>) },
  { key: "origin", title: "Created In", width: "150px", render: (r) => (r.promise ? promiseOrigin(r.promise) : null), hideBelow: 1000 },
  { key: "status", title: "Status", width: "110px", render: (r) => (r.promise ? <StatusDot status={promiseStatus(r.promise.status)} /> : null) },
  {
    key: "joined",
    title: "Joined",
    width: "90px",
    render: (r) => (r.promise ? (r.promise.joined === null ? <span className="secondary">No</span> : <span className="num">Step {r.promise.joined}</span>) : null),
    hideBelow: 760,
  },
];

const ALL = "\u0000all";

export function PromisesView({ promises, onScrolled }: { promises: PromiseRecord[]; onScrolled: (s: boolean) => void }) {
  const selected = useUi((s) => s.selection.promise);
  const [show, setShow] = useState(ALL);
  const [owner, setOwner] = useState(ALL);
  const owners = useMemo(() => [...new Set(promises.map((p) => p.owner))].sort(), [promises]);
  const rows = useMemo(() => {
    const visible = promises.filter((p) => (show === ALL || p.status === "pending") && (owner === ALL || p.owner === owner));
    return groupPromises(visible).flatMap((group): Row[] => [{ group, promise: null }, ...group.promises.map((promise) => ({ group, promise }))]);
  }, [promises, show, owner]);
  return (
    <>
      <div className="view-filters">
        <PopUpButton label="Agent" value={owner} options={[{ value: ALL, label: "All Agents" }, ...owners.map((o) => ({ value: o, label: o }))]} onChange={setOwner} />
        <PopUpButton
          label="Promises"
          value={show}
          options={[
            { value: ALL, label: "All Promises" },
            { value: "open", label: "Open Only" },
          ]}
          onChange={setShow}
        />
      </div>
      <Table
        label="Promises"
        rows={rows}
        rowId={rowId}
        columns={COLUMNS}
        selected={selected}
        onSelect={(id) => ui.select({ promise: id && !id.startsWith("label:") ? id : null, agentBox: null, call: null, step: null })}
        onScrolled={onScrolled}
        empty={<EmptyState title="No Promises">{promises.length ? "None match." : "The run has not started any effect, child or timer."}</EmptyState>}
      />
    </>
  );
}
