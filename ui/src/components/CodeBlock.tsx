import { clsx } from "clsx";
import "./CodeBlock.css";

export function CodeBlock({ children, className }: { children: string; className?: string }) {
  return <pre className={clsx("code-block selectable", className)}>{children}</pre>;
}
