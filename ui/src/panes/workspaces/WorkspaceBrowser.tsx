// A workspace's files beside a preview of the selected one. Used by Workspaces and a run's Files view.
import { useEffect, useMemo, useState } from "react";
import { api, enc } from "../../api/client";
import { useData } from "../../store/data";
import { ui, useUi } from "../../store/ui";
import { Table, type Column } from "../../components/Table";
import { CodeBlock } from "../../components/CodeBlock";
import { EmptyState } from "../../components/EmptyState";
import { parseJson, pretty } from "../../lib/json";
import "./WorkspaceBrowser.css";

const PREVIEW_LIMIT = 256 * 1024;

const COLUMNS: Column<string>[] = [{ key: "name", title: "Name", render: (path) => <span className="mono">{path}</span> }];

export function WorkspaceBrowser({ workspace, onScrolled }: { workspace: string; onScrolled?: (s: boolean) => void }) {
  const files = useData((s) => s.files[workspace]);
  const error = useData((s) => s.errors[`files:${workspace}`]);
  const selected = useUi((s) => s.selection.file);
  const sorted = useMemo(() => [...(files ?? [])].sort(), [files]);
  if (error && !files) return <EmptyState title="Can't Read Files">{error}</EmptyState>;
  if (files && !files.length) return <EmptyState title="No Files" />;
  return (
    <div className="ws-browser">
      <div className="ws-files">
        <Table
          label="Files"
          rows={sorted}
          rowId={(p) => p}
          columns={COLUMNS}
          selected={selected}
          onSelect={(file) => ui.select({ file })}
          {...(onScrolled ? { onScrolled } : {})}
        />
      </div>
      <div className="ws-preview">{selected && sorted.includes(selected) ? <Preview workspace={workspace} path={selected} /> : <div className="ws-hint">Select a file to see it.</div>}</div>
    </div>
  );
}

function Preview({ workspace, path }: { workspace: string; path: string }) {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setText(null);
    setError(null);
    api
      .text(`api/workspaces/${enc(workspace)}/file?path=${enc(path)}`)
      .then((t) => live && setText(t))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [workspace, path]);
  if (error) return <div className="ws-hint">{error}</div>;
  if (text === null) return <div className="ws-hint">Loading…</div>;
  const shown = text.length > PREVIEW_LIMIT ? `${text.slice(0, PREVIEW_LIMIT)}\n…` : text;
  const json = path.endsWith(".json") ? parseJson(shown) : null;
  return (
    <div className="ws-preview-body">
      <div className="ws-preview-name mono ellipsis">{path}</div>
      <CodeBlock className="ws-code">{json?.ok ? pretty(json.value) : shown}</CodeBlock>
    </div>
  );
}
