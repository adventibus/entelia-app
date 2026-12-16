// Text fields (24 px with a focus ring) and a labelled form row for sheets and Settings.
import { clsx } from "clsx";
import { forwardRef, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";
import "./Field.css";

export const TextField = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function TextField({ className, ...rest }, ref) {
  return <input ref={ref} className={clsx("field", className)} spellCheck={false} autoComplete="off" {...rest} />;
});

export const TextArea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function TextArea({ className, ...rest }, ref) {
  return <textarea ref={ref} className={clsx("field field-area mono", className)} spellCheck={false} {...rest} />;
});

/** Label on the left, control on the right (System Settings). */
export function FormRow({ label, htmlFor, children, hint }: { label: ReactNode; htmlFor?: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="form-row">
      <label className="form-label" htmlFor={htmlFor}>
        {label}
      </label>
      <div className="form-control">
        {children}
        {hint && <div className="form-hint">{hint}</div>}
      </div>
    </div>
  );
}
