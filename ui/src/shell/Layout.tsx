// The window: sidebar + the current pane. Panes lay out their own columns (list, detail, inspector).
import type { ReactNode } from "react";
import { clsx } from "clsx";
import { isMac } from "../lib/keyboard";
import { Sidebar } from "./Sidebar";
import "./Layout.css";

// macOS Electron windows draw their traffic lights over the sidebar's top-left corner.
const trafficLights = isMac && /Electron/.test(navigator.userAgent);

export function Layout({ children }: { children: ReactNode }) {
  return (
    <div className={clsx("window", trafficLights && "traffic-lights")}>
      <Sidebar />
      <main className="content">{children}</main>
    </div>
  );
}
