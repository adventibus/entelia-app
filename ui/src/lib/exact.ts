// JSON with its numbers as they were written. JavaScript's own rounds a number of more than 17 digits, and
// one that a person is asked to approve must be the one that is used (user-api.md "Numbers").

/** A number that JavaScript would print otherwise than it was written. */
export class Exact {
  constructor(readonly text: string) {}
  toString(): string {
    return this.text;
  }
}

const NUMBER = /-?\d[\d.eE+-]*/y;

// Stands for "an exact number follows" inside a string. Made anew for each text, so no text can hold it.
const mark = (): string => `${Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16)).join("-")}:`;

/** Like `JSON.parse`; a number that it would change is an `Exact`. */
export function parseExact(text: string): unknown {
  const value: unknown = JSON.parse(text); // it is JSON, or this throws
  const own = mark();
  let out = "";
  let from = 0;
  for (let i = 0; i < text.length; ) {
    const c = text.charCodeAt(i);
    if (c === 0x22) {
      for (i++; text.charCodeAt(i) !== 0x22; i++) if (text.charCodeAt(i) === 0x5c) i++;
      i++;
    } else if (c === 0x2d || (c >= 0x30 && c <= 0x39)) {
      NUMBER.lastIndex = i;
      const n = NUMBER.exec(text)![0];
      if (String(Number(n)) !== n) {
        out += `${text.slice(from, i)}"${own}${n}"`;
        from = i + n.length;
      }
      i += n.length;
    } else i++;
  }
  return from === 0 ? value : revive(JSON.parse(out + text.slice(from)), own);
}

function revive(v: unknown, own: string): unknown {
  if (typeof v === "string") return v.startsWith(own) ? new Exact(v.slice(own.length)) : v;
  if (Array.isArray(v)) return v.map((x) => revive(x, own));
  if (typeof v === "object" && v !== null) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, revive(x, own)]));
  return v;
}

/** Like `JSON.stringify`, every number digit for digit. */
export function printExact(v: unknown, indent?: number): string {
  const own = mark();
  const text = JSON.stringify(v, (_k, x: unknown) => (x instanceof Exact ? own + x.text : x), indent) ?? String(v);
  return text.includes(own) ? text.replace(new RegExp(`"${own}([^"]*)"`, "g"), "$1") : text;
}
