// A confirmation in the page, where the action is (never a browser dialog).
import { useState } from "react";
import { ControlElsewhere } from "../api/session-client";
import { message } from "../store/words";
import { Button } from "./Button";

export function Confirm({ text, action, onConfirm, onClose }: { text: string; action: string; onConfirm: () => Promise<void>; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      onClose();
    } catch (e) {
      if (e instanceof ControlElsewhere) return onClose(); // the banner asks about that one
      setError(message(e));
      setBusy(false);
    }
  };
  return (
    <div className="confirm" role="group" aria-label={text} onKeyDown={(e) => e.key === "Escape" && !busy && onClose()}>
      <span className="confirm-text">{error ?? text}</span>
      <span className="confirm-actions">
        <Button autoFocus small disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        <Button small variant="destructive" disabled={busy} onClick={() => void run()}>
          {action}
        </Button>
      </span>
    </div>
  );
}
