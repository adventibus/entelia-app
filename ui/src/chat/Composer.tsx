// Where the person writes. Enter sends and Shift+Enter breaks the line (on a touch keyboard Enter breaks
// it); what is typed is kept for the tab, so a reload or a new sign-in does not lose it.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { IconButton } from "../components/IconButton";
import { draft, RESTORED } from "../lib/drafts";

const LIMIT = 16_000; // the agent's default `message_chars`

export function Composer({ id, placeholder, onSend, onStop, stopping, disabled, autoFocus }: {
  id: string;
  placeholder: string;
  /** Resolves when the text is the conversation's; rejects to keep it here. */
  onSend: (text: string) => Promise<void>;
  onStop?: () => void;
  stopping?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  const [text, setText] = useState(() => draft.get(id));
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const read = () => setText(draft.get(id));
    read();
    window.addEventListener(RESTORED, read);
    return () => window.removeEventListener(RESTORED, read);
  }, [id]);
  useEffect(() => {
    if (autoFocus && window.matchMedia?.("(pointer: fine)").matches) ref.current?.focus();
  }, [id, autoFocus]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let width = -1;
    const fit = () => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      el.style.height = "auto";
      el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
    };
    fit();
    // also once it is shown (a phone hides this pane behind the list) or the window turns
    const o = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fit);
    o?.observe(el);
    return () => o?.disconnect();
  }, [text]);
  const change = (t: string) => {
    setText(t);
    draft.set(id, t);
  };
  const over = text.length > LIMIT;
  const ready = text.trim() !== "" && !busy && !disabled && !over;
  const send = async () => {
    if (!ready) return;
    const sent = text.trim();
    setBusy(true);
    try {
      await onSend(sent);
      if (draft.get(id).trim() === sent) change("");
    } catch {
      // the text stays; the conversation says why
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="composer"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <textarea
        ref={ref}
        className="composer-text"
        aria-label={placeholder}
        placeholder={placeholder}
        rows={1}
        value={text}
        enterKeyHint="enter"
        onChange={(e) => change(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !window.matchMedia?.("(pointer: coarse)").matches) {
            e.preventDefault();
            void send();
          }
        }}
      />
      {over && (
        <span className="composer-count num" role="status">
          {(text.length - LIMIT).toLocaleString("en")} characters too long
        </span>
      )}
      {onStop && <IconButton icon="stop" label={stopping ? "Stopping…" : "Stop"} className="composer-stop" disabled={Boolean(stopping)} onClick={onStop} />}
      <IconButton icon="send" label="Send" className="composer-send" type="submit" disabled={!ready} />
    </form>
  );
}
