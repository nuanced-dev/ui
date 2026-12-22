import type { CommentMessage } from "./types.js";

export function commentAuthorLabel(message: Pick<CommentMessage, "author" | "by" | "from" | "agent">, viewer: string | undefined): string {
  if (message.author) return message.author;
  if (message.agent && message.from === "user") return message.agent;
  const teammate = message.by && message.by.id !== viewer ? message.by.name : undefined;
  if (message.from === "agent") return teammate ? `Nuanced for ${teammate}` : "Nuanced";
  return teammate ?? "You";
}
