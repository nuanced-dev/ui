import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { buttonClass, type Size, type Variant } from "../../../detent/ui/Button.js";
import { cn } from "../../lib/utils.js";

type ButtonVariant = "primary" | "destructive" | "secondary" | "ghost" | "icon" | "icon-circle";
type ButtonSize = "default" | "compact" | "icon" | "small-icon";

const VARIANTS: Record<ButtonVariant, Variant> = {
  primary: "primary",
  destructive: "danger",
  secondary: "secondary",
  ghost: "ghost",
  icon: "ghost",
  "icon-circle": "ghost"
};

const SIZES: Record<ButtonSize, { size: Size; icon: boolean; extra?: string }> = {
  default: { size: "lg", icon: false, extra: "min-w-24" },
  compact: { size: "md", icon: false, extra: "min-w-14" },
  "small-icon": { size: "sm", icon: true },
  icon: { size: "md", icon: true }
};

const treatments = {
  error: "shrink-0 text-[color:var(--error)] hover:bg-[color:var(--surface-attention-error)] hover:text-[color:var(--error)]",
  muted: "shrink-0 text-[color:var(--text-secondary)] hover:bg-[color:var(--surface-interactive)] hover:text-[color:var(--text-primary)]",
  overlay: "composer-attachment-remove absolute size-7 rounded-full hover:bg-surface focus-visible:outline-ink"
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant: ButtonVariant;
  size?: ButtonSize | null;
  treatment?: keyof typeof treatments;
  asChild?: boolean;
}

export function buttonVariants({ variant, size }: { variant: ButtonVariant; size?: ButtonSize | null }): string {
  const shape = SIZES[size ?? "default"];
  return cn(
    "ui-button",
    buttonClass(VARIANTS[variant], shape.size, shape.icon),
    shape.extra
  );
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, treatment, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        className={cn(
          buttonVariants({ variant, size }),
          treatment && treatments[treatment],
          className
        )}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";

export { Button };
