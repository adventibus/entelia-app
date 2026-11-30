// Engine name, version and whether the app reaches it, at the top of the sidebar.
import { useData } from "../store/data";
import { Icon } from "../components/Icon";
import { StatusDot } from "../components/StatusDot";

export function EngineHeader() {
  const health = useData((s) => s.health);
  const connected = useData((s) => s.connected);
  const caps = useData((s) => s.caps);
  const name = caps?.engine ?? health?.engine ?? "entelia";
  const version = caps?.engine_version ?? health?.version;
  return (
    <div className="engine-header">
      <div className="engine-logo" aria-hidden="true">
        <Icon name="logo" />
      </div>
      <div className="engine-text">
        <div className="engine-name ellipsis">
          {name}
          {version && <span className="engine-version"> {version}</span>}
        </div>
        <StatusDot className="meta" status={connected ? { word: "Connected", tone: "success" } : { word: health ? "Not connected" : "Connecting…", tone: health ? "danger" : "neutral" }} />
      </div>
    </div>
  );
}
