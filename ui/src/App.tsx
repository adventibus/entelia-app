import { useEffect } from "react";
import { ChatPane } from "./chat/ChatPane";
import { NewPane } from "./chat/NewPane";
import { NeedsPane } from "./interaction/NeedsPane";
import { useRoute, type Route } from "./lib/route";
import { SettingsPane } from "./settings/SettingsPane";
import { Banner } from "./shell/Banner";
import { Broken, FirstRun, Loading, SignIn } from "./shell/Gate";
import { Sidebar } from "./shell/Sidebar";
import { SkillsPane } from "./skills/SkillsPane";
import { core } from "./store/core";
import { useApp } from "./store/state";
import { FilesPane } from "./workspaces/FilesPane";

function Pane({ route }: { route: Route }) {
  switch (route.pane) {
    case "chat":
      return <ChatPane key={route.key} id={route.key} />;
    case "needs":
      return <NeedsPane />;
    case "files":
      return <FilesPane path={route.path} />;
    case "skills":
      return <SkillsPane {...(route.name ? { name: route.name } : {})} />;
    case "settings":
      return <SettingsPane />;
    default:
      return <NewPane />;
  }
}

export function App() {
  const phase = useApp((s) => s.phase);
  const waiting = useApp((s) => s.prompts.filter((p) => p.status === "pending").length);
  const route = useRoute();
  useEffect(() => {
    document.title = waiting ? `(${waiting}) Entelia` : "Entelia";
  }, [waiting]);
  useEffect(() => {
    const back = () => {
      if (!document.hidden && useApp.getState().phase.at === "ready" && useApp.getState().session) void core.list();
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, []);
  switch (phase.at) {
    case "loading":
      return <Loading />;
    case "broken":
      return <Broken error={phase.error} />;
    case "signin":
      return <SignIn {...(phase.error ? { error: phase.error } : {})} />;
    case "local":
      return <FirstRun />;
    case "ready":
      return (
        <div className="app" data-home={route.pane === "home" ? "" : undefined}>
          <aside className="sidebar">
            <Sidebar />
          </aside>
          <main className="main">
            <Banner />
            <Pane route={route} />
          </main>
        </div>
      );
  }
}
