export interface ConversationMessage {
  id: string;
  role: string;
  kind: "text" | "activity" | "user_input_response";
  content: string;
  requestId?: string;
  assistantMessagePhase?: "commentary" | "final_answer";
  isStreaming?: boolean;
  visualization?: unknown;
}
function isAssistantTextMessage(message: ConversationMessage): boolean {
  return message.role === "assistant" && message.kind === "text" && !message.visualization;
}
function isInlineActivityMessage(message: ConversationMessage): boolean {
  return message.kind === "activity";
}
export function findFinalAssistantMessageIds(messages: ConversationMessage[]): Set<string> {
  const finalIds = new Set<string>();
  const latestLegacyAssistantTextByResponse = new Map<string, ConversationMessage>();
  const responseIndices = new Map<string, number>();

  for (const message of messages) {
    if (!isAssistantTextMessage(message) || message.assistantMessagePhase === "commentary") {
      continue;
    }
    if (!message.requestId) {
      finalIds.add(message.id);
      continue;
    }

    const turnKey = `request:${message.requestId}`;
    const responseIndex = responseIndices.get(turnKey) ?? 0;
    const responseKey = `${turnKey}:response:${responseIndex}`;
    if (message.assistantMessagePhase === "final_answer") {
      finalIds.add(message.id);
      latestLegacyAssistantTextByResponse.delete(responseKey);
      responseIndices.set(turnKey, responseIndex + 1);
    } else {
      latestLegacyAssistantTextByResponse.set(responseKey, message);
    }
  }

  for (const message of latestLegacyAssistantTextByResponse.values()) {
    finalIds.add(message.id);
  }
  return finalIds;
}

export function findCompletedAssistantMessageIds(
  messages: ConversationMessage[],
  finalAssistantMessageIds: Set<string>,
  options?: { activeRequestId?: string; isStreaming?: boolean }
): Set<string> {
  return new Set(
    messages
      .filter(isAssistantTextMessage)
      .filter((message) => finalAssistantMessageIds.has(message.id))
      .filter((message) =>
        message.isStreaming !== true &&
        message.content.trim().length > 0 &&
        !(
          !(message.assistantMessagePhase === "final_answer" && message.isStreaming === false) &&
          options?.isStreaming === true &&
          Boolean(options.activeRequestId) &&
          message.requestId === options.activeRequestId
        )
      )
      .map((message) => message.id)
  );
}

type MessageTurn = { key: string };

export type MessageGroup<T extends ConversationMessage> = (
  | { kind: "single"; message: Exclude<T, { kind: "activity" }> }
  | { kind: "activity-run"; messages: Array<Exclude<T, { kind: "user_input_response" }>>; hasFollowingFinalAnswer: boolean }
) & { turn: MessageTurn };

export function groupMessages<T extends ConversationMessage>(
  messages: T[],
  finalAssistantMessageIds: Set<string>,
  completedAssistantMessageIds: Set<string>
): MessageGroup<T>[] {
  const groups: MessageGroup<T>[] = [];
  const turns = new Map<string, MessageTurn>();
  const responseIndices = new Map<string, number>();
  let unscopedTurnIndex = 0;

  for (const message of messages) {
    if (message.role === "user" && message.kind !== "user_input_response") {
      unscopedTurnIndex += 1;
    }
    const turnKey = message.requestId ? `request:${message.requestId}` : `unscoped:${unscopedTurnIndex}`;
    const responseIndex = responseIndices.get(turnKey) ?? 0;
    const responseKey = `${turnKey}:response:${responseIndex}`;
    let turn = turns.get(responseKey);
    if (!turn) {
      turn = { key: responseKey };
      turns.set(responseKey, turn);
    }

    if (
      isInlineActivityMessage(message) ||
      (isAssistantTextMessage(message) && !finalAssistantMessageIds.has(message.id))
    ) {
      const last = groups[groups.length - 1];
      if (last?.kind === "activity-run" && last.turn === turn) {
        last.messages.push(message as Exclude<T, { kind: "user_input_response" }>);
      } else {
        groups.push({ kind: "activity-run", messages: [message as Exclude<T, { kind: "user_input_response" }>], hasFollowingFinalAnswer: false, turn });
      }
      continue;
    }
    groups.push({ kind: "single", message: message as Exclude<T, { kind: "activity" }>, turn });
    if (isAssistantTextMessage(message) && message.assistantMessagePhase === "final_answer") {
      responseIndices.set(turnKey, responseIndex + 1);
    }
  }
  const answeredTurns = new Set<MessageTurn>();
  for (let index = groups.length - 1; index >= 0; index -= 1) {
    const group = groups[index];
    if (group.kind === "single" && completedAssistantMessageIds.has(group.message.id)) {
      answeredTurns.add(group.turn);
    } else if (group.kind === "activity-run") {
      group.hasFollowingFinalAnswer = answeredTurns.has(group.turn);
    }
  }
  return groups;
}

export function formatActivityRunSummary(count: number): string {
  return `${count} ${count === 1 ? "step" : "steps"}`;
}
