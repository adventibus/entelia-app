// Shortcuts. ⌘ on macOS, Ctrl elsewhere; the sidebar and inspector use ⌃⌘S and ⌥⌘I on macOS and Ctrl+Alt+S
// and Ctrl+Alt+I elsewhere (Ctrl+Shift+I opens developer tools in browsers). Keyboard-initiated surfaces
// never animate, so the last input kind is tracked.
import { useCallback, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useUi } from "../store/ui";

export const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

export const KEY_COMMAND = isMac ? "⌘K" : "Ctrl+K";
export const KEY_NEW = isMac ? "⌘N" : "Ctrl+N";
export const KEY_FIND = isMac ? "⌘F" : "Ctrl+F";
export const MOD_SIDEBAR = isMac ? "⌃⌘S" : "Ctrl+Alt+S";
export const MOD_INSPECTOR = isMac ? "⌥⌘I" : "Ctrl+Alt+I";

export type Shortcut = "command" | "newRun" | "find" | "sidebar" | "inspector";

export function shortcutOf(e: Pick<KeyboardEvent, "metaKey" | "ctrlKey" | "altKey" | "shiftKey" | "code">): Shortcut | null {
  const mod = isMac ? e.metaKey : e.ctrlKey;
  if (!mod || e.shiftKey) return null;
  if (isMac) {
    if (e.ctrlKey && !e.altKey && e.code === "KeyS") return "sidebar";
    if (e.altKey && !e.ctrlKey && e.code === "KeyI") return "inspector";
    if (e.ctrlKey || e.altKey) return null;
  } else {
    if (e.altKey && e.code === "KeyS") return "sidebar";
    if (e.altKey && e.code === "KeyI") return "inspector";
    if (e.altKey || e.metaKey) return null;
  }
  if (e.code === "KeyK") return "command";
  if (e.code === "KeyN") return "newRun";
  if (e.code === "KeyF") return "find";
  return null;
}

function inField(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return Boolean(el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable));
}

/** Global shortcuts; returns the uninstaller. Inside fields only ⌘K, ⌘F and Esc act. */
export function installShortcuts(on: Record<Shortcut, () => void>): () => void {
  const onKey = (e: KeyboardEvent) => {
    useUi.setState({ lastInput: "keyboard" });
    const shortcut = shortcutOf(e);
    if (!shortcut) return;
    if (inField(e.target) && shortcut !== "command" && shortcut !== "find") return;
    e.preventDefault();
    on[shortcut]();
  };
  const onPointer = () => useUi.setState({ lastInput: "pointer" });
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("pointerdown", onPointer, true);
  return () => {
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("pointerdown", onPointer, true);
  };
}

/** ↑/↓ move the selection, Return opens, Esc clears it. Attach to a focusable list or table. */
export function useListNavigation(ids: readonly string[], selected: string | null | undefined, onSelect: (id: string | null) => void, onOpen?: (id: string) => void) {
  return useCallback(
    (e: ReactKeyboardEvent) => {
      if (inField(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      const at = selected ? ids.indexOf(selected) : -1;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (!ids.length) return;
        const next = e.key === "ArrowDown" ? Math.min(ids.length - 1, at + 1) : at < 0 ? ids.length - 1 : Math.max(0, at - 1);
        const id = ids[next];
        if (id !== undefined) onSelect(id);
      } else if (e.key === "Enter" && selected && onOpen) {
        e.preventDefault();
        onOpen(selected);
      } else if (e.key === "Escape" && selected) {
        e.preventDefault();
        e.stopPropagation();
        onSelect(null);
      }
    },
    [ids, selected, onSelect, onOpen],
  );
}
