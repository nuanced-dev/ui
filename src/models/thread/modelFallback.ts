import type { ModelFallback } from "./records.js";

export function describeModelFallback(fallback: ModelFallback): string {
  return `${fallback.savedModel} is unavailable (${fallback.reason}), so Home uses ${fallback.model} for now. Home's saved model is unchanged and is used again once it's available.`;
}
