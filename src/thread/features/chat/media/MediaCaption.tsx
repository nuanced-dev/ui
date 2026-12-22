import { CommandButton } from "../../../../detent/ui/CommandButton.js";
import type { ReactElement, ReactNode } from "react";

export type MediaAction = {
  label: string;
  accessibleLabel?: string;
  onSelect: () => void;
  disabled?: boolean;
};

export function MediaCaption({ title, detail, actions }: {
  title: ReactNode;
  detail?: ReactNode;
  actions: MediaAction[];
}): ReactElement {
  return <figcaption className="media-caption">
    <span className="media-caption-text">
      <span className="media-caption-title">{title}</span>
      {detail ? <span className="media-caption-detail">{detail}</span> : null}
    </span>
    {actions.length ? <span className="media-caption-actions">
      {actions.map((action) => <CommandButton variant="caption" key={action.label} aria-label={action.accessibleLabel}
        disabled={action.disabled} onClick={action.onSelect}>{action.label}</CommandButton>)}
    </span> : null}
  </figcaption>;
}
