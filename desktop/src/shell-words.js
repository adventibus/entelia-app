// @ts-check
// POSIX shell words: split a command line the way `sh` would (quotes and backslashes, no expansion), and
// join words back so the UI shows a command that can be pasted into a terminal.

/** @param {string} line */
export function splitWords(line) {
  /** @type {string[]} */
  const words = [];
  let word = "";
  let inWord = false;
  /** @type {"'" | '"' | null} */
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote === "'") {
      if (c === "'") quote = null;
      else word += c;
    } else if (quote === '"') {
      if (c === '"') quote = null;
      else if (c === "\\" && i + 1 < line.length && '"\\$`'.includes(line[i + 1] ?? "")) word += line[++i];
      else word += c;
    } else if (c === "'" || c === '"') {
      quote = c;
      inWord = true;
    } else if (c === "\\" && i + 1 < line.length) {
      word += line[++i];
      inWord = true;
    } else if (/\s/.test(c ?? "")) {
      if (inWord) words.push(word);
      word = "";
      inWord = false;
    } else {
      word += c;
      inWord = true;
    }
  }
  if (quote) throw new Error("the command has an unclosed quote");
  if (inWord) words.push(word);
  return words;
}

/** @param {string[]} words */
export function joinWords(words) {
  return words.map((w) => (w && /^[A-Za-z0-9_@%+=:,./-]+$/.test(w) ? w : `'${w.replace(/'/g, `'"'"'`)}'`)).join(" ");
}
