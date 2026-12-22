import {
  findCompletedAssistantMessageIds,
  findFinalAssistantMessageIds,
  groupMessages,
  type ConversationMessage
} from "./chatPresentation.js";
import type { ActivityChatMessage } from "./models.js";

type PresentedMessage = ConversationMessage & { error?: string; unprompted?: boolean };

function activityOf(message: PresentedMessage): Partial<ActivityChatMessage> {
  return message.kind === "activity" ? message as PresentedMessage & Partial<ActivityChatMessage> : {};
}

function isThinkingPlaceholder(message: PresentedMessage): boolean {
  const activity = activityOf(message);
  return message.kind === "activity" && activity.activityLabel === "Thinking" &&
    !message.content && !message.error &&
    !activity.activityToolName && !activity.activityCommandPreview && !activity.activityCommandDisplay &&
    !activity.activityToolOutput && !activity.activityFilePaths?.length && !activity.activityCollaboration &&
    (activity.activityRawType === "turn/started" || (
      activity.activityItemType === "reasoning" && activity.activityPhase === "thinking" &&
      ["item/started", "item/updated", "item/completed"].includes(activity.activityRawType ?? "")
    ));
}

export function chatMessagesForPresentation<M extends PresentedMessage>(messages: readonly M[]): M[] {
  const copy = messages.filter((message) => message.unprompted !== true);
  const finals = findFinalAssistantMessageIds(copy);
  const completed = findCompletedAssistantMessageIds(copy, finals);
  const hidden = new Set(
    groupMessages(copy, finals, completed).flatMap((group) =>
      group.kind === "activity-run" && group.messages.every(isThinkingPlaceholder) && (
        group.messages.every((message) => activityOf(message).activityState === "completed") ||
        group.messages.every((message) => activityOf(message).activityRawType === "turn/started" && activityOf(message).activityState !== "running")
      ) ? group.messages.map((message) => message.id) : []
    )
  );
  return hidden.size ? copy.filter((message) => !hidden.has(message.id)) : copy;
}
