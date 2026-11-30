// The one open sheet or alert. Props are a snapshot taken when it opened, so a reload never changes a form
// the person is filling in.
import type { ComponentType } from "react";
import { ui, useUi, type SheetKind } from "../store/ui";
import { SHEETS } from "./sheets";

export interface SheetComponentProps {
  props: Record<string, unknown>;
  instant: boolean;
  open: boolean;
  onClose: () => void;
}

export type SheetComponent = ComponentType<SheetComponentProps>;
export type SheetRegistry = Record<SheetKind, SheetComponent>;

export function SheetHost() {
  const sheet = useUi((s) => s.sheet);
  if (!sheet) return null;
  const Component = SHEETS[sheet.kind];
  return <Component key={sheet.kind} props={sheet.props} instant={sheet.instant} open onClose={ui.closeSheet} />;
}
