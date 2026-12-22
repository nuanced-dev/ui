import type { ReactNode } from "react";
import type { DocumentSyncState } from "../shared/types.js";
import { wordCount } from "./blocks.js";
import { SaveIndicator, type SaveState } from "./SaveIndicator.js";
import { Timestamp } from "./Timestamp.js";

export function DocumentFooter({ content, saveState, saveError, updatedAt, sync, children }: {
  content: string;
  saveState: SaveState;
  saveError?: string;
  updatedAt?: string;
  sync?: DocumentSyncState;
  children?: ReactNode;
}) {
  const words = wordCount(content);
  return <footer className="editor-footer">
    <span className="editor-footer-facts">
      <span>{words} words</span>
      {updatedAt && <Timestamp at={updatedAt} prefix="Last edited" className="editor-footer-edited" />}
    </span>
    {children}
    <SaveIndicator state={saveState} error={saveError} sync={sync} />
  </footer>;
}
