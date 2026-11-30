// Settings: the engine, live updates, access, tokens (where the engine has them), capabilities, and — in the
// desktop app — the process group.
import { useState, type ReactNode } from "react";
import type { Capabilities } from "../../api/types";
import { processManagement, runtimeConfigurable, useData } from "../../store/data";
import { ui } from "../../store/ui";
import { savedToken, saveToken } from "../../api/client";
import { refreshNow } from "../../store/sync";
import { Toolbar } from "../../components/Toolbar";
import { Button } from "../../components/Button";
import { TextField } from "../../components/Field";
import { Group, Row } from "./Group";
import { TokensSection } from "./TokensSection";
import { RuntimeConfigSection } from "./RuntimeConfigSection";

const CAPABILITY_WORDS: Record<string, string> = {
  events: "Event stream",
  compile: "Compile",
  process_management: "Process management",
  runtime_config: "Process group settings",
  worker_registration: "Worker registration",
  workspace_management: "Workspace management",
  tokens: "Tokens",
};

/** The engine sends `{url}` of an attached runtime manager; the desktop server substitutes "app". */
export function runtimeWords(runtime: Capabilities["runtime"], managed: boolean): ReactNode {
  if (runtime === "app") return "This app";
  if (runtime && typeof runtime === "object" && typeof runtime.url === "string") return <span className="mono selectable">{runtime.url}</span>;
  return managed ? "Yes" : "None";
}

const STREAM_WORDS = { off: "Not connected", connecting: "Connecting…", live: "Event stream", polling: "Long polling" } as const;

export function SettingsPane() {
  const caps = useData((s) => s.caps);
  const stream = useData((s) => s.stream);
  const managed = useData(processManagement);
  const configurable = useData(runtimeConfigurable);
  const [scrolled, setScrolled] = useState(false);
  const [token, setToken] = useState(savedToken);
  const yes = (on: boolean | undefined) => (on ? "Yes" : "No");

  return (
    <div className="pane">
      <div className="column">
        <Toolbar title="Settings" sidebarToggle scrolled={scrolled} status />
        <div className="scroller pad" onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 0)}>
          <div className="settings">
            <Group title="Engine">
              <Row label="Engine">{caps?.engine ?? "—"}</Row>
              <Row label="Version">
                <span className="num">{caps?.engine_version ?? "—"}</span>
              </Row>
              <Row label="API">{caps?.api_version ?? "—"}</Row>
              <Row label="Protocol">{caps?.protocol?.join(", ") ?? "—"}</Row>
              <Row label="Store">{caps?.store ?? "—"}</Row>
              <Row label="Workspace">{caps?.workspace?.provider ?? "—"}</Row>
              <Row label="Live updates">{STREAM_WORDS[stream]}</Row>
              <Row label="Runtime">{runtimeWords(caps?.runtime, managed)}</Row>
            </Group>

            <Group
              title="Access"
              footer={
                <>
                  <span className="grow">Sent with every request from this browser. Leave it empty on a loopback engine.</span>
                  <Button
                    onClick={() => {
                      saveToken(token.trim());
                      ui.say(token.trim() ? "Token saved" : "Token removed");
                      void refreshNow();
                    }}
                  >
                    Save
                  </Button>
                </>
              }
            >
              <Row label="API token" htmlFor="settings-token">
                <TextField id="settings-token" type="password" value={token} placeholder="None" onChange={(e) => setToken(e.target.value)} />
              </Row>
            </Group>

            {caps?.capabilities.tokens && <TokensSection />}

            {configurable && <RuntimeConfigSection />}

            <Group title="Capabilities">
              {Object.entries(CAPABILITY_WORDS).map(([key, label]) => (
                <Row key={key} label={label}>
                  {yes(caps?.capabilities[key as keyof NonNullable<typeof caps>["capabilities"]])}
                </Row>
              ))}
            </Group>
          </div>
        </div>
      </div>
    </div>
  );
}
