import type { AppSnapshot } from "./models.js";

export function conversationKey(workspaceId?: string, threadId?: string): string {
  return JSON.stringify([workspaceId ?? "", threadId ?? ""]);
}

export function resolveSelectedThreadId(snapshot: AppSnapshot): string | undefined {
  return snapshot.selectedThread?.id ??
    snapshot.selectedThreadId ??
    snapshot.selectedSpec?.id ??
    snapshot.selectedSpecId;
}
