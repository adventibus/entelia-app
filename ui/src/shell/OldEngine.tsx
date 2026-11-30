// An engine this app cannot talk to (management API other than v1, or no worker protocol 1): one clear
// message instead of screens that would fail one request at a time.
import type { Capabilities } from "../api/types";
import { Toolbar } from "../components/Toolbar";
import { EmptyState } from "../components/EmptyState";

export function OldEngine({ caps }: { caps: Capabilities }) {
  const version = caps.engine_version ? ` ${caps.engine_version}` : "";
  return (
    <div className="pane">
      <div className="column">
        <Toolbar title="Engine Not Supported" sidebarToggle status />
        <EmptyState title={`This app needs entelia 0.0.1`}>
          {`The engine at this address is ${caps.engine ?? "entelia"}${version}, with management API ${caps.api_version ?? "unknown"} and protocol ${
            (caps.protocol ?? []).join(", ") || "unknown"
          }. This app speaks management API 1 and protocol 1. Upgrade the engine, or open the app version that matches it.`}
        </EmptyState>
      </div>
    </div>
  );
}
