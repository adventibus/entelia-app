// Confirmations for workers: stopping the engine, removing a supervised worker.
import { useState } from "react";
import type { SheetComponentProps } from "../../shell/SheetHost";
import { actions } from "../../store/actions";
import { Alert } from "../../components/Alert";

function useBusy(onClose: () => void) {
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    await work();
    setBusy(false);
    onClose();
  };
  return { busy, run };
}

export function StopEngineAlert({ props, instant, open, onClose }: SheetComponentProps) {
  const { name } = props as { name: string };
  const { busy, run } = useBusy(onClose);
  return (
    <Alert open={open} instant={instant} title="Stop the engine?" actionLabel="Stop" busy={busy} onClose={onClose} onAction={() => run(() => actions.process(name, "stop"))}>
      Runs pause and workers lose their connection until you start it again.
    </Alert>
  );
}

export function RemoveWorkerAlert({ props, instant, open, onClose }: SheetComponentProps) {
  const { name } = props as { name: string };
  const { busy, run } = useBusy(onClose);
  return (
    <Alert open={open} instant={instant} title={`Remove ${name}?`} actionLabel="Remove" busy={busy} onClose={onClose} onAction={() => run(() => actions.removeWorker(name))}>
      The worker stops and is no longer started with the app.
    </Alert>
  );
}
