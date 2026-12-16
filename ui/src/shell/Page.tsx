// A pane: its title bar (with the way back on a phone) and its content.
import type { ReactNode } from "react";
import { IconButton } from "../components/IconButton";
import { go } from "../lib/route";

export function Page({ title, actions, children, back }: { title: ReactNode; actions?: ReactNode; children: ReactNode; back?: () => void }) {
  return (
    <div className="page">
      <header className="page-bar">
        <IconButton icon="back" label={back ? "Back" : "Conversations"} className={back ? "page-back" : "page-back phone-only"} onClick={back ?? (() => go({ pane: "home" }))} />
        <h1 className="page-title ellipsis">{title}</h1>
        <div className="page-actions">{actions}</div>
      </header>
      {children}
    </div>
  );
}
