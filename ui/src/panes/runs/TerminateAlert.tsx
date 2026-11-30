// Ending an agent: Terminate (TERM cancels everything it owns; its parent sees it cancelled) and Kill (KILL
// ends its whole subtree at once). Both ask first; neither can be undone.
import type { SheetComponentProps } from "../../shell/SheetHost";
import { actions } from "../../store/actions";
import { useOperation } from "../../lib/operation";
import { Alert } from "../../components/Alert";

function EndAlert({ props, instant, open, onClose, kill }: SheetComponentProps & { kill: boolean }) {
  const { busy, run: send } = useOperation();
  const { run, agent, label } = props as { run: string; agent: string; label: string };
  const whole = run === agent;
  const verb = kill ? "Kill" : "Terminate";
  return (
    <Alert
      open={open}
      instant={instant}
      title={`${verb} ${label}?`}
      actionLabel={verb}
      busy={busy}
      onClose={onClose}
      onAction={async () => {
        const done = await send((op) => actions.signal(run, agent, kill ? "KILL" : "TERM", undefined, op));
        if (done !== undefined) onClose();
      }}
    >
      {kill
        ? `${whole ? "The run" : "This agent"} and every agent under it end at once, without waiting for what they started. This can't be undone.`
        : whole
          ? "Everything the run started is cancelled and the run ends. This can't be undone."
          : "Everything this agent started is cancelled and it ends; its parent sees it cancelled. This can't be undone."}
    </Alert>
  );
}

export function TerminateAlert(props: SheetComponentProps) {
  return <EndAlert {...props} kill={false} />;
}

export function KillAlert(props: SheetComponentProps) {
  return <EndAlert {...props} kill />;
}
