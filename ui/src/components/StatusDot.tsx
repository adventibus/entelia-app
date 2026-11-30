// Status is a 7 px dot beside its word, never colour alone.
import { clsx } from "clsx";
import type { Status } from "../lib/status";
import "./StatusDot.css";

export function StatusDot({ status, className }: { status: Status; className?: string }) {
  return (
    <span className={clsx("status", className)}>
      <span className={clsx("dot", `dot-${status.tone}`, status.hollow && "dot-hollow")} aria-hidden="true" />
      <span className="status-word">{status.word}</span>
    </span>
  );
}
