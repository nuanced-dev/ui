import type { ReactElement } from "react";
import { cn } from "../../lib/utils.js";

type RunningSpinnerSize = "sidebar" | "button";
type RunningSpinnerTone = "muted" | "accent" | "inverse";

type RunningSpinnerProps = {
  className?: string;
  size?: RunningSpinnerSize;
  tone?: RunningSpinnerTone;
};

export function RunningSpinner({
  className,
  size = "sidebar",
  tone = "muted"
}: RunningSpinnerProps): ReactElement {
  return (
    <span
      className={cn(
        "running-spinner",
        `running-spinner-${size}`,
        `running-spinner-${tone}`,
        className
      )}
      aria-hidden="true"
    />
  );
}
