import type { CodexModel } from "./models.js";

export function normalizeReasoningEffort(raw: string | undefined): string | undefined {
  const trimmed = raw?.trim().toLowerCase();
  return trimmed ? trimmed : undefined;
}

export function visibleCodexModels(
  models: CodexModel[],
  hiddenModelIds: readonly string[] | undefined
): CodexModel[] {
  if (!hiddenModelIds || hiddenModelIds.length === 0) {
    return models;
  }
  const hidden = new Set(hiddenModelIds);
  const visible = models.filter((model) => !hidden.has(model.id));
  return visible.length > 0 ? visible : models;
}

export function pickReasoningEffortForModel(model: CodexModel | undefined, preferred?: string): string | undefined {
  if (!model || model.reasoningEfforts.length === 0) {
    return undefined;
  }

  const normalizedPreferred = normalizeReasoningEffort(preferred);
  if (normalizedPreferred && model.reasoningEfforts.includes(normalizedPreferred)) {
    return normalizedPreferred;
  }

  const normalizedDefault = normalizeReasoningEffort(model.defaultReasoningEffort);
  if (normalizedDefault && model.reasoningEfforts.includes(normalizedDefault)) {
    return normalizedDefault;
  }

  return model.reasoningEfforts[0];
}
