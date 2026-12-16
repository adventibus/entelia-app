// Typed text survives a reload and a new sign-in: kept for the tab, per conversation.
const PREFIX = "entelia.draft/";
export const RESTORED = "entelia:draft";

export const draft = {
  get: (key: string): string => sessionStorage.getItem(PREFIX + key) ?? "",
  set: (key: string, text: string): void => {
    try {
      if (text) sessionStorage.setItem(PREFIX + key, text);
      else sessionStorage.removeItem(PREFIX + key);
    } catch {
      // full or forbidden: the text stays in the field
    }
  },
  /** Puts text back into its field (a message that could not be sent), unless something new is there. */
  restore: (key: string, text: string): void => {
    if (draft.get(key)) return;
    draft.set(key, text);
    window.dispatchEvent(new CustomEvent(RESTORED, { detail: key }));
  },
  clear: (): void => {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith(PREFIX)) sessionStorage.removeItem(k);
  },
};
