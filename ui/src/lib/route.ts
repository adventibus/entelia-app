// Hash routes: #/new, #/c/<session>/<conversation>, #/needs, #/files/<path>, #/skills[/<name>], #/settings.
// The hash is never sent to the server, and the host needs no rule for it.
import { useSyncExternalStore } from "react";

export type Route =
  | { pane: "home" }
  | { pane: "new" }
  | { pane: "chat"; key: string }
  | { pane: "needs" }
  | { pane: "files"; path: string }
  | { pane: "skills"; name?: string }
  | { pane: "settings" };

const decode = (s: string): string => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

export function parseRoute(hash: string): Route {
  const [head = "", ...rest] = hash.replace(/^#\/?/, "").split("/").map(decode);
  switch (head) {
    case "c":
      return rest.length >= 2 ? { pane: "chat", key: rest.join("/") } : { pane: "home" };
    case "new":
      return { pane: "new" };
    case "needs":
    case "settings":
      return { pane: head };
    case "files":
      return { pane: "files", path: rest.join("/") };
    case "skills":
      return rest[0] ? { pane: "skills", name: rest[0] } : { pane: "skills" };
    default:
      return { pane: "home" };
  }
}

export function formatRoute(r: Route): string {
  const enc = (s: string) => s.split("/").map(encodeURIComponent).join("/");
  switch (r.pane) {
    case "home":
      return "#/";
    case "chat":
      return `#/c/${enc(r.key)}`;
    case "files":
      return r.path ? `#/files/${enc(r.path)}` : "#/files";
    case "skills":
      return r.name ? `#/skills/${encodeURIComponent(r.name)}` : "#/skills";
    default:
      return `#/${r.pane}`;
  }
}

/** At once: what is typed next goes to the new place (a set `location.hash` is told of only later). */
export function go(r: Route): void {
  const hash = formatRoute(r);
  if (hash === location.hash) return;
  history.pushState(null, "", hash);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}

const subscribe = (f: () => void) => {
  window.addEventListener("hashchange", f);
  return () => window.removeEventListener("hashchange", f);
};

export function useRoute(): Route {
  return parseRoute(useSyncExternalStore(subscribe, () => location.hash));
}
