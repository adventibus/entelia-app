import type { ComponentType } from "react";
import type { Pane } from "../lib/route";
import { RunsPane } from "../panes/runs/RunsPane";
import { NeedsPane } from "../panes/needs/NeedsPane";
import { AgentsPane } from "../panes/agents/AgentsPane";
import { EffectsPane } from "../panes/effects/EffectsPane";
import { WorkersPane } from "../panes/workers/WorkersPane";
import { WorkspacesPane } from "../panes/workspaces/WorkspacesPane";
import { SettingsPane } from "../panes/settings/SettingsPane";

export const PANES: Record<Pane, ComponentType> = {
  runs: RunsPane,
  needs: NeedsPane,
  agents: AgentsPane,
  effects: EffectsPane,
  workers: WorkersPane,
  workspaces: WorkspacesPane,
  settings: SettingsPane,
};
