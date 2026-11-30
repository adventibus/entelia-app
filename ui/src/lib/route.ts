// Hash routes: #/runs[/:id][?view=…], #/needs[/:item], #/agents[/:name], #/effects[/:name], #/workers[/:name],
// #/workspaces[/:id], #/settings. Ids may hold slashes (agent and promise ids), so they are encoded.
import { useSyncExternalStore } from "react";

export type Pane = "runs" | "needs" | "agents" | "effects" | "workers" | "workspaces" | "settings";
export type RunView = "graph" | "timeline" | "promises" | "calls" | "files";

export const PANES: Pane[] = ["runs", "needs", "agents", "effects", "workers", "workspaces", "settings"];
export const RUN_VIEWS: RunView[] = ["graph", "timeline", "promises", "calls", "files"];

export interface Route {
  pane: Pane;
  id?: string;
  view?: RunView;
}

export function parseRoute(hash: string): Route {
  const [path = "", query = ""] = hash.replace(/^#\/?/, "").split("?");
  const [head, ...rest] = path.split("/");
  const pane = PANES.includes(head as Pane) ? (head as Pane) : "runs";
  const route: Route = { pane };
  if (rest.length && rest[0]) {
    try {
      route.id = decodeURIComponent(rest.join("/"));
    } catch {
      route.id = rest.join("/");
    }
  }
  const view = new URLSearchParams(query).get("view");
  if (pane === "runs" && RUN_VIEWS.includes(view as RunView)) route.view = view as RunView;
  return route;
}

export function formatRoute(route: Route): string {
  let hash = `#/${route.pane}`;
  if (route.id) hash += `/${encodeURIComponent(route.id)}`;
  if (route.view && route.view !== "graph") hash += `?view=${route.view}`;
  return hash;
}

export function navigate(route: Route, replace = false): void {
  const hash = formatRoute(route);
  if (hash === location.hash) return;
  if (replace) history.replaceState(null, "", hash);
  else location.hash = hash;
  if (replace) window.dispatchEvent(new HashChangeEvent("hashchange"));
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => location.hash);
  return parseRouteCached(hash);
}

let lastHash = "\0";
let lastRoute: Route = { pane: "runs" };
function parseRouteCached(hash: string): Route {
  if (hash !== lastHash) {
    lastHash = hash;
    lastRoute = parseRoute(hash);
  }
  return lastRoute;
}
