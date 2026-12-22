import { Icon } from "./icons.js";
import type { DocumentSyncState } from "../shared/types.js";

export type SaveState = "saved" | "dirty" | "saving" | "error" | "conflict" | "missing";

export function SaveIndicator({ state, error, sync }: { state: SaveState; error?: string; sync?: DocumentSyncState }) {
  const labels: Record<SaveState, string> = {
    saved: sync === "synced" ? "Draft synced to cloud" : sync === "offline" ? "Saved locally · waiting to sync" : sync === "pending" ? "Saved locally · syncing…" : "Saved",
    dirty: "Editing",
    saving: "Saving…",
    error: "Not saved — retrying",
    conflict: "Not saved — file changed",
    missing: "Not saved — file missing",
  };
  return (
    <span className={`saved save-${state}`} title={error}>
      {state === "saved" && <Icon name="check" />} {labels[state]}
    </span>
  );
}
