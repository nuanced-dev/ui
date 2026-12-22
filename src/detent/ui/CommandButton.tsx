import type { ComponentPropsWithRef } from "react";

const variants = {
  primary: "primary",
  secondary: "secondary",
  quiet: "quiet",
  text: "text-button",
  icon: "icon-button",
  settings: "settings-button",
  share: "share-primary",
  suggestion: "sg-action",
  mention: "mi-btn",
  comment: "cs-action",
  preview: "file-preview-card-action",
  caption: "media-caption-action",
  dismiss: "app-recoverable-error-dismiss",
  scroll: "chat-scroll-to-bottom",
  intro: "intro-action-row",
  embedded: ""
};

type CommandProps = ComponentPropsWithRef<"button"> & {
  variant: keyof typeof variants;
};

export function CommandButton({ variant, className, type = "button", ...props }: CommandProps) {
  const classes = [variants[variant], className].filter(Boolean).join(" ");
  return <button type={type} className={classes || undefined} {...props} />;
}
