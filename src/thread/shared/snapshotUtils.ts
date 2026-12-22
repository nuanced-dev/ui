import type { AppSnapshot } from "./models.js";

export function resolveSelectedThreadId(snapshot: AppSnapshot): string | undefined {
  return snapshot.selectedThread?.id ??
    snapshot.selectedThreadId ??
    snapshot.selectedSpec?.id ??
    snapshot.selectedSpecId;
}
