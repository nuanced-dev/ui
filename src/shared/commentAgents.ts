import type { CommentMessage } from "./types.js";

function isAgentMessage(message: Pick<CommentMessage, "from" | "agent">): boolean {
  return message.from === "agent" || Boolean(message.agent);
}

export function latestAgentMessageIndex(messages: ReadonlyArray<Pick<CommentMessage, "from" | "agent">>): number {
  for (let index = messages.length - 1; index >= 0; index -= 1) if (isAgentMessage(messages[index])) return index;
  return -1;
}
