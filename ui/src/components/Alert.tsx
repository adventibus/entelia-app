// An alert for a destructive action: app icon, a title sentence, short text, Cancel and a red action.
// Neither button is the default, so Return does not destroy anything.
import { AlertDialog } from "@base-ui/react/alert-dialog";
import type { ReactNode } from "react";
import { Button } from "./Button";
import { Icon } from "./Icon";
import "./Alert.css";

export interface AlertProps {
  open: boolean;
  instant?: boolean;
  title: string;
  children?: ReactNode;
  actionLabel: string;
  onAction: () => void | Promise<void>;
  onClose: () => void;
  busy?: boolean;
}

export function Alert({ open, instant, title, children, actionLabel, onAction, onClose, busy }: AlertProps) {
  const flag = instant ? { "data-instant": "" } : {};
  return (
    <AlertDialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="alert-backdrop" {...flag} />
        <AlertDialog.Popup className="alert" {...flag}>
          <div className="alert-icon" aria-hidden="true">
            <Icon name="logo" size={20} />
          </div>
          <AlertDialog.Title className="alert-title">{title}</AlertDialog.Title>
          {children && <AlertDialog.Description className="alert-text" render={<div />}>{children}</AlertDialog.Description>}
          <div className="alert-actions">
            <AlertDialog.Close render={<Button />} disabled={busy}>
              Cancel
            </AlertDialog.Close>
            <Button variant="destructive" disabled={busy} onClick={() => void onAction()}>
              {actionLabel}
            </Button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
