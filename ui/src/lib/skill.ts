// A skill is a folder with a SKILL.md whose front matter names it (entelia_agent.harness.front_matter).

/** Folder names the Agent lists (harness.NAME). */
export const SKILL_NAME = /^[A-Za-z0-9_-]{1,64}$/;

export interface Skill {
  name: string;
  description: string;
}

export function frontMatter(text: string): Skill | null {
  const lines = text.split(/\r?\n/);
  if (lines[0]?.trim() !== "---") return null;
  const meta: Record<string, string> = {};
  for (const line of lines.slice(1)) {
    if (line.trim() === "---") return meta.name && meta.description ? { name: meta.name, description: meta.description } : null;
    const at = line.indexOf(":");
    if (at >= 0) meta[line.slice(0, at).trim()] = line.slice(at + 1).trim().replace(/^"+|"+$/g, "");
  }
  return null;
}

export const body = (text: string): string => text.replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/, "");

/** What is wrong with a SKILL.md, or null. */
export function problem(text: string): string | null {
  const meta = frontMatter(text);
  if (!meta) return "A SKILL.md begins with a block between two lines of three dashes (---) that has a name: and a description: line. This one does not.";
  if (!SKILL_NAME.test(meta.name)) return `The name “${meta.name}” can have only letters, digits, - and _, and at most 64 of them.`;
  return null;
}
