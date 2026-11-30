import { Switch as BaseSwitch } from "@base-ui/react/switch";
import "./Switch.css";

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <BaseSwitch.Root className="switch" checked={checked} onCheckedChange={(on) => onChange(on)} aria-label={label} disabled={Boolean(disabled)}>
      <BaseSwitch.Thumb className="switch-thumb" />
    </BaseSwitch.Root>
  );
}
