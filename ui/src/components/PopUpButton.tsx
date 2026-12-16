// Pop-up button (one value out of a list): Base UI Select. The menu scales out of the button.
import { Select } from "@base-ui/react/select";
import { Icon } from "./Icon";
import "./PopUpButton.css";

export interface PopUpButtonProps {
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  label: string;
  id?: string;
}

export function PopUpButton({ value, options, onChange, label, id }: PopUpButtonProps) {
  const current = options.find((o) => o.value === value);
  return (
    <Select.Root value={value} onValueChange={(v) => v !== null && onChange(String(v))} items={options}>
      <Select.Trigger className="popup-button" aria-label={label} {...(id ? { id } : {})}>
        <Select.Value className="ellipsis">{() => current?.label ?? "Choose…"}</Select.Value>
        <Select.Icon className="popup-icon">
          <Icon name="chevron" size={12} />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner className="popup-positioner" sideOffset={4} alignItemWithTrigger={false}>
          <Select.Popup className="menu-popup">
            {options.map((o) => (
              <Select.Item key={o.value} value={o.value} className="menu-item">
                <span className="menu-check">
                  <Select.ItemIndicator>
                    <Icon name="check" size={12} />
                  </Select.ItemIndicator>
                </span>
                <Select.ItemText>{o.label}</Select.ItemText>
              </Select.Item>
            ))}
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}
