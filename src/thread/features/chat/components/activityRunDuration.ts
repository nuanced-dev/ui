import type { ActivityChatMessage, ChatMessage } from "../../../shared/models.js";

function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.max(0, Math.round(ms))}ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 1 : 0)}s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${Math.round(seconds - minutes * 60)}s`;
}

export function activityRunDuration(messages: readonly ChatMessage[]): string | undefined {
  const timed = messages.filter((message): message is ActivityChatMessage =>
    message.kind === "activity" && typeof message.activityStartedAtMs === "number");
  if (timed.length < 2 || timed.some((message) => message.activityEndedAtMs === undefined)) return undefined;
  const startedAt = Math.min(...timed.map((message) => message.activityStartedAtMs!));
  const endedAt = Math.max(...timed.map((message) => message.activityEndedAtMs!));
  return formatDuration(endedAt - startedAt);
}
