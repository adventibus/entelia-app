// A sheet drops from the top of the window: Cancel + the default button; Return submits, Esc cancels.
// Opened from the keyboard it appears without animation.
import { Dialog } from "@base-ui/react/dialog";
import type { FormEvent, ReactNode } from "react";
import { clsx } from "clsx";
import { Button } from "./Button";
import "./Sheet.css";

export interface SheetProps {
  open: boolean;
  instant?: boolean;
  title: string;
  submitLabel: string;
  onSubmit: () => void | Promise<void>;
  onClose: () => void;
  children: ReactNode;
  busy?: boolean;
  canSubmit?: boolean;
  wide?: boolean;
  /** A sheet that only shows something (a new token's secret): one Done button. */
  doneOnly?: boolean;
}

export function Sheet({ open, instant, title, submitLabel, onSubmit, onClose, children, busy, canSubmit = true, wide, doneOnly }: SheetProps) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!busy && canSubmit) void onSubmit();
  };
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="sheet-backdrop" {...(instant ? { "data-instant": "" } : {})} />
        <Dialog.Popup className={clsx("sheet", wide && "sheet-wide")} {...(instant ? { "data-instant": "" } : {})}>
          <form onSubmit={submit} className="sheet-form">
            <Dialog.Title className="sheet-title">{title}</Dialog.Title>
            <div className="sheet-body">{children}</div>
            <div className="sheet-actions">
              {!doneOnly && (
                <Dialog.Close render={<Button />} disabled={busy}>
                  Cancel
                </Dialog.Close>
              )}
              <Button type="submit" variant="prominent" disabled={busy || !canSubmit}>
                {submitLabel}
              </Button>
            </div>
          </form>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
