import type { AgentAnswer } from "../api/types";

/** Says that the agent's answer above it is not all of it. */
export function Cut({ of }: { of: AgentAnswer | null | undefined }) {
  const t = of?.truncated;
  if (typeof t !== "object" || t === null) return null;
  return (
    <p className="meta unsure" role="note">
      This answer was cut: these are the first {t.kept.toLocaleString("en")} of its {t.chars.toLocaleString("en")} characters.
    </p>
  );
}
