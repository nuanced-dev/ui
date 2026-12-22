import type { CommentThread, EditProposal } from "./types.js";

export function pendingEdits(thread: CommentThread): EditProposal[] {
  return thread.messages.flatMap((message) => message.edit?.status === "pending" ? [message.edit] : []);
}

export function pendingEdit(thread: CommentThread): EditProposal | undefined {
  return pendingEdits(thread).at(-1);
}
