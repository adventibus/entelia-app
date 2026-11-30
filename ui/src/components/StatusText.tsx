// Toolbar status: a short line for ~4 s after an action (a check, or a red warning). Never a toast.
import { useEffect, useState } from "react";
import { clsx } from "clsx";
import { useUi } from "../store/ui";
import { Icon } from "./Icon";
import "./StatusText.css";

const SHOWN_MS = 4000;

export function StatusText() {
  const status = useUi((s) => s.status);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!status) return;
    setVisible(true);
    const t = setTimeout(() => setVisible(false), Math.max(0, SHOWN_MS - (Date.now() - status.at)));
    return () => clearTimeout(t);
  }, [status]);
  return (
    <span className={clsx("status-text", status?.kind === "bad" && "status-text-bad", visible && "status-text-on")} role="status" aria-live="polite">
      {status && (
        <>
          <Icon name={status.kind === "bad" ? "warning" : "check"} size={12} />
          <span className="ellipsis">{status.text}</span>
        </>
      )}
    </span>
  );
}
