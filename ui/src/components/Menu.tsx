import { Menu as Base } from "@base-ui/react/menu";
import { IconButton } from "./IconButton";
import "./PopUpButton.css";

export interface MenuEntry {
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  danger?: boolean;
}

export function Menu({ label, entries }: { label: string; entries: MenuEntry[] }) {
  return (
    <Base.Root>
      <Base.Trigger render={<IconButton icon="more" label={label} />} />
      <Base.Portal>
        <Base.Positioner className="popup-positioner" sideOffset={4} align="end">
          <Base.Popup className="menu-popup">
            {entries.map((e) => (
              <Base.Item key={e.label} className={e.danger ? "menu-item menu-danger" : "menu-item"} disabled={Boolean(e.disabled)} onClick={e.onSelect}>
                {e.label}
              </Base.Item>
            ))}
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  );
}
