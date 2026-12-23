import type { ChatMessage } from "../../shared/models.js";

const REASONING_EFFORT_LABELS: Record<string, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra High"
};

function formatModelDisplaySegment(value: string): string {
  if (/^gpt$/i.test(value)) {
    return "GPT";
  }
  if (/^[0-9]+(?:\.[0-9]+)*$/.test(value)) {
    return value;
  }
  return `${value.charAt(0).toUpperCase()}${value.slice(1).toLowerCase()}`;
}

export function formatModelDisplayName(value: string): string {
  return value
    .trim()
    .split(/([-\s_]+)/)
    .filter((part) => part.length > 0)
    .map((part) => (/^[-\s_]+$/.test(part) ? part : formatModelDisplaySegment(part)))
    .join("");
}

export function formatReasoningEffortLabel(value: string): string {
  const normalizedValue = value.trim().toLowerCase();
  const predefinedLabel = REASONING_EFFORT_LABELS[normalizedValue];
  if (predefinedLabel) {
    return predefinedLabel;
  }

  return normalizedValue
    .split(/[_\s-]+/)
    .filter((part) => part.length > 0)
    .map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
    .join(" ");
}

export function extractComposerMessageHistory(messages: ChatMessage[]): string[] {
  return messages.flatMap((message) => {
    if (message.kind !== "text" || message.role !== "user" || message.isSelf === false || message.content.trim().length === 0) {
      return [];
    }
    return [message.content];
  });
}

export function nextComposerModelId(
  models: readonly { id: string }[],
  currentModelId: string | undefined
): string | undefined {
  if (models.length === 0) {
    return undefined;
  }
  const currentIndex = models.findIndex((model) => model.id === currentModelId);
  const next = models[(currentIndex + 1) % models.length];
  return next.id === currentModelId ? undefined : next.id;
}
