// A button that changes something on the engine: one operation id per button (kept for a retry after a
// lost answer, renewed after success), and disabled while its request is in flight.
import type { ReactNode } from "react";
import { useOperation } from "../lib/operation";
import { Button } from "./Button";

interface Props {
  children: ReactNode;
  variant?: "push" | "prominent" | "destructive";
  /** The request; undefined means it did not succeed (actions.ts). */
  act: (operation: string) => Promise<unknown>;
}

export function ActionButton({ children, variant, act }: Props) {
  const { busy, run } = useOperation();
  return (
    <Button {...(variant ? { variant } : {})} disabled={busy} onClick={() => void run(act)}>
      {children}
    </Button>
  );
}
