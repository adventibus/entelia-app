// What an action was, or is to be, given: the command or the path first, the rest by name, in full.
import { printExact } from "../lib/exact";
import { command, plain } from "../lib/tools";

const shown = (v: unknown): string => plain(typeof v === "string" ? v : printExact(v, 2));

export function ActionInput({ input }: { input: unknown }) {
  const fields = typeof input === "object" && input !== null && !Array.isArray(input) ? { ...(input as Record<string, unknown>) } : null;
  let main = fields ? "" : shown(input);
  if (fields && Array.isArray(fields.argv) && fields.argv.length) {
    main = plain(command(fields.argv));
    delete fields.argv;
  } else if (fields && typeof fields.path === "string") {
    main = plain(fields.path);
    delete fields.path;
  }
  return (
    <>
      {main && <pre tabIndex={0}>{main}</pre>}
      {Object.entries(fields ?? {}).map(([k, v]) => (
        <div key={k} className="prompt-field">
          <span className="meta">{k === "text" ? "Content" : plain(k)}</span>
          <pre tabIndex={0}>{shown(v)}</pre>
        </div>
      ))}
    </>
  );
}
