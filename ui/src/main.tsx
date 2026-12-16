import { CSPProvider } from "@base-ui/react/csp-provider";
import { Tooltip } from "@base-ui/react/tooltip";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { core } from "./store/core";
import "./styles/tokens.css";
import "./styles/motion.css";
import "./styles/base.css";
import "./styles/app.css";

void core.start();
// the installation's link opened in a tab that already shows it: only the fragment changes
window.addEventListener("hashchange", () => {
  if (location.hash.startsWith("#token=")) location.reload();
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <CSPProvider disableStyleElements>
      <Tooltip.Provider delay={600}>
        <App />
      </Tooltip.Provider>
    </CSPProvider>
  </StrictMode>,
);
