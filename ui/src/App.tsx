import { useRoute, type Pane } from "./lib/route";
import { compatible, useData } from "./store/data";
import { Layout } from "./shell/Layout";
import { CommandMenu } from "./shell/CommandMenu";
import { SheetHost } from "./shell/SheetHost";
import { OldEngine } from "./shell/OldEngine";
import { PANES } from "./shell/panes";

export function App() {
  const route = useRoute();
  const caps = useData((s) => s.caps);
  const Current = PANES[route.pane as Pane];
  // Settings stay reachable (the token, the process group); every other pane needs API v1.
  const old = caps && !compatible(caps) && route.pane !== "settings";
  return (
    <Layout>
      {old ? <OldEngine caps={caps} /> : <Current />}
      <CommandMenu />
      <SheetHost />
    </Layout>
  );
}
