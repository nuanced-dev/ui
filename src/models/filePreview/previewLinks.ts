import type { PaneTarget, PreviewFile } from "../remoteHost/paneLinks.js";

export type { FileReference, PaneError, PaneErrorCode, PaneResult, PaneTarget, ParsedLink, PreviewFile } from "../remoteHost/paneLinks.js";

export interface FilePreviewContent {
  file: PreviewFile;
  text?: string;
  mediaUrl?: string;
}
export type ResolvedPaneLink = { kind: "web"; url: string } | { kind: "anchor"; heading: string } |
  ({ kind: "file" } & FilePreviewContent);

export interface ResolvePaneLinkInput extends PaneTarget {
  href: string;
  source: "chat" | "file";
  sourceFileId?: string;
}
export const MAX_PREVIEW_FILES_PER_TARGET = 8;
export const paneTargetKey = (target: PaneTarget): string => `${target.workspaceId}:${target.threadId}`;
