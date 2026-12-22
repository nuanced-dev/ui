import * as React from "react";
import { cn } from "../../lib/utils.js";

const fieldClasses = {
  answer: "disambiguation-inline-input w-full border border-border rounded-lg bg-card text-text py-2 px-[var(--gap-control)]",
  find: "file-preview-find-input",
};

type InputProps = React.InputHTMLAttributes<HTMLInputElement> & {
  appearance?: keyof typeof fieldClasses;
};

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, appearance, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={appearance ? cn(fieldClasses[appearance], className) || undefined : cn(
          "flex h-[var(--dt-control-lg)] w-full rounded-[var(--dt-radius-control)] border border-[color:var(--stroke-strong)] bg-[color:var(--surface-elevated)] px-2.5 py-1 text-[13px] text-[color:var(--text-primary)] transition-[border-color,background-color,color,box-shadow] [transition-duration:var(--motion-fast)] [transition-timing-function:var(--ease-standard)] outline-none placeholder:text-[color:var(--text-tertiary)] focus-visible:border-[color:color-mix(in_srgb,var(--accent)_55%,var(--stroke-strong))] focus-visible:ring-[3px] focus-visible:ring-[color:var(--focus-ring)] disabled:cursor-not-allowed disabled:opacity-50",
          className
        )}
        ref={ref}
        {...props}
      />
    );
  }
);
Input.displayName = "Input";

export { Input };
export type { InputProps };
