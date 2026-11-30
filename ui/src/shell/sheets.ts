// Every sheet and alert the app can open, by kind.
import type { SheetRegistry } from "./SheetHost";
import { NewRunSheet } from "../panes/runs/NewRunSheet";
import { KillAlert, TerminateAlert } from "../panes/runs/TerminateAlert";
import { SendMessageSheet } from "../panes/runs/SendMessageSheet";
import { DecideSheet } from "../panes/needs/DecideSheet";
import { AddWorkerSheet } from "../panes/workers/AddWorkerSheet";
import { RemoveWorkerAlert, StopEngineAlert } from "../panes/workers/WorkerAlerts";
import { NewTokenSheet } from "../panes/settings/NewTokenSheet";
import { RevokeTokenAlert } from "../panes/settings/RevokeTokenAlert";

export const SHEETS: SheetRegistry = {
  newRun: NewRunSheet,
  terminate: TerminateAlert,
  kill: KillAlert,
  sendMessage: SendMessageSheet,
  decide: DecideSheet,
  addWorker: AddWorkerSheet,
  stopEngine: StopEngineAlert,
  removeWorker: RemoveWorkerAlert,
  newToken: NewTokenSheet,
  revokeToken: RevokeTokenAlert,
};
