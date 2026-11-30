import { useState } from "react";
import type { SheetComponentProps } from "../../shell/SheetHost";
import { actions } from "../../store/actions";
import { Alert } from "../../components/Alert";

export function RevokeTokenAlert({ props, instant, open, onClose }: SheetComponentProps) {
  const { name } = props as { name: string };
  const [busy, setBusy] = useState(false);
  return (
    <Alert
      open={open}
      instant={instant}
      title={`Revoke ${name}?`}
      actionLabel="Revoke"
      busy={busy}
      onClose={onClose}
      onAction={async () => {
        setBusy(true);
        await actions.revokeToken(name);
        setBusy(false);
        onClose();
      }}
    >
      Anything using it loses access at once.
    </Alert>
  );
}
