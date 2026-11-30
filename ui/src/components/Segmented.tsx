// Segmented control: equal-width noun segments, 24 px. Switching views is instant (no sliding indicator).
import { Toggle } from "@base-ui/react/toggle";
import { ToggleGroup } from "@base-ui/react/toggle-group";
import "./Segmented.css";

export interface SegmentedProps<T extends string> {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  label: string;
}

export function Segmented<T extends string>({ value, options, onChange, label }: SegmentedProps<T>) {
  return (
    <ToggleGroup
      className="segmented"
      aria-label={label}
      value={[value]}
      onValueChange={(next) => {
        const [picked] = next as T[];
        if (picked) onChange(picked);
      }}
    >
      {options.map((o) => (
        <Toggle key={o.value} value={o.value} className="segment">
          {o.label}
        </Toggle>
      ))}
    </ToggleGroup>
  );
}
