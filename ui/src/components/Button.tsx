// macOS push button: 24 px (20 px small), no border, faint control shadow, no hover tint. Pressing darkens
// at once and scales to 0.97. One prominent button per view at most; destructive is a red label.
import { clsx } from "clsx";
import { forwardRef, type ButtonHTMLAttributes } from "react";
import "./Button.css";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "push" | "prominent" | "destructive";
  small?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "push", small, className, type = "button", ...rest },
  ref,
) {
  return <button ref={ref} type={type} className={clsx("btn", `btn-${variant}`, small && "btn-small", className)} {...rest} />;
});
