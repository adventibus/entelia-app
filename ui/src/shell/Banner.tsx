// One strip over the panes for what is true of the whole app now: the most pressing one only.
import { useEffect, useState } from "react";
import { Button } from "../components/Button";
import { core } from "../store/core";
import { useApp } from "../store/state";
import { message } from "../store/words";
import { go } from "../lib/route";
import { TokenForm } from "./Gate";

function useLate(on: boolean, ms: number): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!on) return setLate(false);
    const t = setTimeout(() => setLate(true), ms);
    return () => clearTimeout(t);
  }, [on, ms]);
  return on && late;
}

export function Banner() {
  const s = useApp();
  const [error, setError] = useState<string | null>(null);
  const away = useLate(s.reach !== "ok", 1_200);
  const [busy, setBusy] = useState(false);
  if (s.signedOut)
    return (
      <div className="banner" role="alert">
        <span>Your sign-in has ended. What you typed stays here.</span>
        {s.config?.auth.kind === "oidc" ? (
          <Button variant="prominent" onClick={() => void core.signInAgain()}>
            Sign in again
          </Button>
        ) : (
          <TokenForm label="Go on" onToken={(t) => void core.signInAgain(t)} />
        )}
      </div>
    );
  if (s.control)
    return (
      <div className="banner" role="alert">
        <span>{error ?? "Another device or tab of yours has the place from which questions are answered and work is stopped. Use it here instead?"}</span>
        <Button disabled={busy} onClick={() => useApp.setState({ control: null })}>
          Not now
        </Button>
        <Button
          variant="prominent"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            setError(null);
            core
              .takeControl()
              .catch((e) => setError(message(e)))
              .finally(() => setBusy(false));
          }}
        >
          Use it here
        </Button>
      </div>
    );
  if (s.lanesFull)
    return (
      <div className="banner" role="alert">
        <span>Your session is open in as many tabs and devices as it takes. Close some of them to go on here.</span>
        <Button
          onClick={() => {
            useApp.setState({ lanesFull: null });
            go({ pane: "settings" });
          }}
        >
          Open Settings
        </Button>
      </div>
    );
  if (away)
    return (
      <div className="banner" role="status">
        <span>{s.reach === "lost" ? "No connection to the server. Trying again; work already started goes on." : "The system is restarting. Work goes on from where it was saved."}</span>
      </div>
    );
  if (s.local)
    return (
      <div className="banner" role="status">
        <span>{s.local.state === "error" ? `The agent could not restart: ${s.local.error ?? "unknown reason"}.` : s.local.state === "settings" ? "The agent needs its model set in Settings." : "The agent restarts with the new settings."}</span>
      </div>
    );
  if (s.restored)
    return (
      <div className="banner" role="status">
        <span>The system was restored to an earlier state. Your latest messages may be missing here although they were carried out.</span>
        <Button onClick={() => useApp.setState({ restored: false })}>Understood</Button>
      </div>
    );
  return null;
}
