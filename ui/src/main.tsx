import { Tooltip } from "@base-ui/react/tooltip";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { installShortcuts } from "./lib/keyboard";
import { startSync } from "./store/sync";
import { ui, useUi } from "./store/ui";
import { useData } from "./store/data";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/motion.css";

installShortcuts({
  command: () => useUi.setState((s) => ({ commandOpen: !s.commandOpen })),
  newRun: () => ui.openSheet("newRun"),
  find: () => {
    const field = [...document.querySelectorAll<HTMLInputElement>("[data-pane-search]")].find((el) => el.offsetParent !== null);
    field?.focus();
    field?.select();
  },
  sidebar: ui.toggleSidebar,
  inspector: ui.toggleInspector,
});
const sync = startSync();

// Screenshots and the end-to-end tests wait for the first data.
void sync.ready.then(() => {
  document.body.dataset.ready = useData.getState().connected ? "connected" : "offline";
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Tooltip.Provider delay={600}>
      <App />
    </Tooltip.Provider>
  </StrictMode>,
);
