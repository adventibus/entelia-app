// A 28 px borderless symbol button with a tooltip naming it (and its shortcut).
import { Tooltip } from "@base-ui/react/tooltip";
import { clsx } from "clsx";
import { forwardRef, type ButtonHTMLAttributes } from "react";
import { Icon, type IconName } from "./Icon";
import "./IconButton.css";

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: IconName;
  label: string;
  shortcut?: string;
  pressed?: boolean;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon, label, shortcut, pressed, className, disabled, type = "button", ...rest },
  ref,
) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger
        ref={ref}
        render={<button type={type} disabled={disabled} />}
        className={clsx("ib", className)}
        aria-label={label}
        {...(pressed !== undefined ? { "aria-pressed": pressed } : {})}
        {...rest}
      >
        <Icon name={icon} />
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Positioner sideOffset={6}>
          <Tooltip.Popup className="tooltip">
            {label}
            {shortcut && <kbd className="tooltip-key">{shortcut}</kbd>}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
});
