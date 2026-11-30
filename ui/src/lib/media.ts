// Window size classes: ≥1000 everything docked; 760–999 the inspector overlays; <760 the sidebar overlays
// and list and detail share one column.
import { useSyncExternalStore } from "react";

export type SizeClass = "wide" | "medium" | "narrow";

const queries = typeof window === "undefined" ? null : { wide: window.matchMedia("(min-width: 1000px)"), medium: window.matchMedia("(min-width: 760px)") };

function current(): SizeClass {
  if (!queries) return "wide";
  return queries.wide.matches ? "wide" : queries.medium.matches ? "medium" : "narrow";
}

function subscribe(onChange: () => void) {
  queries?.wide.addEventListener("change", onChange);
  queries?.medium.addEventListener("change", onChange);
  return () => {
    queries?.wide.removeEventListener("change", onChange);
    queries?.medium.removeEventListener("change", onChange);
  };
}

export function useSizeClass(): SizeClass {
  return useSyncExternalStore(subscribe, current, () => "wide");
}

const minWidthQueries = new Map<number, MediaQueryList>();

/** Whether the window is at least `px` wide, following resizes. */
export function useMinWidth(px: number): boolean {
  let query = minWidthQueries.get(px);
  if (!query && typeof window !== "undefined") {
    query = window.matchMedia(`(min-width: ${px}px)`);
    minWidthQueries.set(px, query);
  }
  return useSyncExternalStore(
    (onChange) => {
      query?.addEventListener("change", onChange);
      return () => query?.removeEventListener("change", onChange);
    },
    () => query?.matches ?? true,
    () => true,
  );
}
