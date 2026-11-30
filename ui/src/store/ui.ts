// What the person is doing: selection, open panels, search text, drafts, the open sheet, toolbar status.
// Panels' open state is remembered between launches; nothing polled is ever bound to an input.
import { create } from "zustand";
import type { Pane } from "../lib/route";

export type SheetKind =
  | "newRun"
  | "terminate"
  | "sendMessage"
  | "kill"
  | "decide"
  | "newToken"
  | "addWorker"
  | "stopEngine"
  | "removeWorker"
  | "revokeToken";

export interface Sheet {
  kind: SheetKind;
  props: Record<string, unknown>;
  /** Opened from the keyboard: appears without animation. */
  instant: boolean;
}

export interface Selection {
  call: string | null;
  agentBox: string | null;
  promise: string | null;
  /** A timeline event, by seq. */
  step: number | null;
  file: string | null;
}

export interface UiState {
  sidebarOpen: boolean;
  /** The docked inspector's state, remembered between launches. */
  inspectorOpen: boolean;
  /** The current pane's inspector overlays the content (a narrow window); then it starts closed. */
  inspectorOverlay: boolean;
  overlayOpen: boolean;
  selection: Selection;
  search: Partial<Record<Pane, string>>;
  status: { text: string; kind: "ok" | "bad"; at: number } | null;
  commandOpen: boolean;
  sheet: Sheet | null;
  drafts: Record<string, string>;
  lastInput: "keyboard" | "pointer";
}

const KEY = "entelia.app.ui";

function remembered(): { sidebarOpen?: boolean; inspectorOpen?: boolean } {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}");
  } catch {
    return {};
  }
}

const saved = remembered();
const wide = typeof window === "undefined" || window.innerWidth >= 1000;

export const inspectorVisible = (s: UiState) => (s.inspectorOverlay ? s.overlayOpen : s.inspectorOpen);

export const useUi = create<UiState>(() => ({
  // Below 1000 px the sidebar starts hidden so the list and the open item keep their width.
  sidebarOpen: (saved.sidebarOpen ?? true) && wide,
  inspectorOpen: saved.inspectorOpen ?? true,
  inspectorOverlay: !wide,
  overlayOpen: false,
  selection: { call: null, agentBox: null, promise: null, step: null, file: null },
  search: {},
  status: null,
  commandOpen: false,
  sheet: null,
  drafts: {},
  lastInput: "pointer",
}));

useUi.subscribe((s, prev) => {
  if (s.sidebarOpen === prev.sidebarOpen && s.inspectorOpen === prev.inspectorOpen) return;
  // Narrower windows hide the sidebar by themselves; only a wide window's choice is remembered.
  if (window.innerWidth < 1000) return;
  try {
    localStorage.setItem(KEY, JSON.stringify({ sidebarOpen: s.sidebarOpen, inspectorOpen: s.inspectorOpen }));
  } catch {
    // Storage blocked: the panels still work, they are just not remembered.
  }
});

export const ui = {
  select(patch: Partial<Selection>) {
    useUi.setState((s) => ({ selection: { ...s.selection, ...patch } }));
  },
  toggleSidebar() {
    useUi.setState((s) => ({ sidebarOpen: !s.sidebarOpen }));
  },
  toggleInspector() {
    useUi.setState((s) => (s.inspectorOverlay ? { overlayOpen: !s.overlayOpen } : { inspectorOpen: !s.inspectorOpen }));
  },
  showInspector() {
    useUi.setState((s) => (s.inspectorOverlay ? { overlayOpen: true } : { inspectorOpen: true }));
  },
  setSearch(pane: Pane, text: string) {
    useUi.setState((s) => ({ search: { ...s.search, [pane]: text } }));
  },
  say(text: string, kind: "ok" | "bad" = "ok") {
    useUi.setState({ status: { text, kind, at: Date.now() } });
  },
  openSheet(kind: SheetKind, props: Record<string, unknown> = {}) {
    useUi.setState((s) => ({ sheet: { kind, props, instant: s.lastInput === "keyboard" }, commandOpen: false }));
  },
  closeSheet() {
    useUi.setState({ sheet: null });
  },
  setDraft(id: string, text: string) {
    useUi.setState((s) => ({ drafts: { ...s.drafts, [id]: text } }));
  },
  clearDraft(id: string) {
    useUi.setState((s) => {
      const { [id]: _, ...rest } = s.drafts;
      return { drafts: rest };
    });
  },
};
