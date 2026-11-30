// Times in words: relative within a week, an absolute date after that. Engine times are epoch seconds.

export function plural(n: number, word: string, many = `${word}s`): string {
  return `${n} ${n === 1 ? word : many}`;
}

const WEEK = 7 * 24 * 3600;

export function relative(epochSeconds: number | null | undefined, nowMs = Date.now()): string {
  if (epochSeconds == null) return "—";
  const ago = Math.max(0, nowMs / 1000 - epochSeconds);
  if (ago >= WEEK) return absolute(epochSeconds);
  if (ago < 10) return "Just now";
  if (ago < 60) return `${Math.floor(ago)} s ago`;
  if (ago < 3600) return `${Math.floor(ago / 60)} min ago`;
  if (ago < 86400) return `${Math.floor(ago / 3600)} h ago`;
  return plural(Math.floor(ago / 86400), "day") + " ago";
}

export function absolute(epochSeconds: number): string {
  return new Date(epochSeconds * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function clock(epochSeconds: number | null | undefined): string {
  if (epochSeconds == null) return "—";
  return new Date(epochSeconds * 1000).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  });
}

/** A length of time, coarse: "45 s", "12 min", "3 h 5 min", "2 days". */
export function duration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return "—";
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86400) {
    const m = Math.floor((s % 3600) / 60);
    return `${Math.floor(s / 3600)} h${m ? ` ${m} min` : ""}`;
  }
  return plural(Math.floor(s / 86400), "day");
}
