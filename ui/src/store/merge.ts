// Reloads replace whole lists. Keeping the previous object for every row that did not change
// lets memoised rows skip rendering and keeps virtualised lists where the reader left them.

export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  return JSON.stringify(a) === JSON.stringify(b);
}

export function mergeById<T>(prev: readonly T[] | null | undefined, next: readonly T[], key: (item: T) => string): T[] {
  if (!prev) return [...next];
  const old = new Map(prev.map((item) => [key(item), item]));
  let changed = prev.length !== next.length;
  const out = next.map((item, i) => {
    const before = old.get(key(item));
    const keep = before !== undefined && sameJson(before, item) ? before : item;
    if (keep !== prev[i]) changed = true;
    return keep;
  });
  return changed ? out : (prev as T[]);
}

/** The previous value when nothing changed, else the new one. */
export function keepIfSame<T>(prev: T, next: T): T {
  return sameJson(prev, next) ? prev : next;
}
