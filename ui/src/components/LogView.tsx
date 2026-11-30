// Live log lines. Follows new lines while the reader is at the bottom; stays put once they scroll up.
import { useLayoutEffect, useRef } from "react";
import "./LogView.css";

export function LogView({ lines, empty = "No output yet." }: { lines: string[]; empty?: string }) {
  const ref = useRef<HTMLPreElement>(null);
  const atBottom = useRef(true);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [lines]);
  return (
    <pre
      ref={ref}
      className="log-view selectable"
      aria-label="Logs"
      onScroll={(e) => {
        const el = e.currentTarget;
        atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
      }}
    >
      {lines.length ? lines.map((l) => l.replace(/\n$/, "")).join("\n") : empty}
    </pre>
  );
}
