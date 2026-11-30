// The desktop app's process group: which engine it starts, where its data lives, its port. Saved to the
// app's runtime.yaml; takes effect at the next launch.
import { useEffect, useState } from "react";
import { useData } from "../../store/data";
import { actions } from "../../store/actions";
import { Button } from "../../components/Button";
import { TextField } from "../../components/Field";
import { Group, Row } from "./Group";

export function RuntimeConfigSection() {
  const config = useData((s) => s.runtimeConfig);
  const [draft, setDraft] = useState<{ binary: string; data_dir: string; port: string; python: string } | null>(null);
  // Fill the form once when the config first arrives; later polls never overwrite what is being typed.
  useEffect(() => {
    if (config && !draft) {
      setDraft({
        binary: config.engine.binary ?? "",
        data_dir: config.engine.data_dir ?? "",
        port: String(config.engine.port ?? ""),
        python: config.python ?? "",
      });
    }
  }, [config, draft]);
  if (!config || !draft) return null;
  if (config.engine.url) {
    return (
      <Group title="Process Group" footer={<span className="mono">{config.path}</span>}>
        <Row label="Engine">
          <span className="mono">{config.engine.url}</span>
        </Row>
      </Group>
    );
  }
  const port = Number(draft.port);
  const valid = Number.isInteger(port) && port > 0 && port < 65536;
  const set = (key: keyof typeof draft) => (e: React.ChangeEvent<HTMLInputElement>) => setDraft({ ...draft, [key]: e.target.value });
  return (
    <Group
      title="Process Group"
      footer={
        <>
          <span className="grow mono ellipsis" title={config.path}>
            {config.path}
          </span>
          <Button
            disabled={!valid}
            onClick={() =>
              void actions.saveRuntimeConfig({
                engine: { ...(draft.binary ? { binary: draft.binary } : {}), data_dir: draft.data_dir, port },
                python: draft.python || null,
              })
            }
          >
            Save
          </Button>
        </>
      }
    >
      <Row label="Engine binary" htmlFor="rt-binary">
        <TextField id="rt-binary" className="mono" value={draft.binary} placeholder="Bundled" onChange={set("binary")} />
      </Row>
      <Row label="Data folder" htmlFor="rt-data">
        <TextField id="rt-data" className="mono" value={draft.data_dir} onChange={set("data_dir")} />
      </Row>
      <Row label="Port" htmlFor="rt-port">
        <TextField id="rt-port" className="num" inputMode="numeric" value={draft.port} aria-invalid={!valid} onChange={set("port")} />
      </Row>
      <Row label="Python" htmlFor="rt-python">
        <TextField id="rt-python" className="mono" value={draft.python} placeholder="python3 on PATH" onChange={set("python")} />
      </Row>
    </Group>
  );
}
