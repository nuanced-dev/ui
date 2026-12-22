import type { ThreadTarget } from "./api.js";

export function createHomeSelection(initial?: ThreadTarget) {
  let target = initial;
  const listeners = new Set<(selected: ThreadTarget) => void>();
  return {
    current: () => target,
    select(next: ThreadTarget) {
      target = { workspaceId: next.workspaceId, threadId: next.threadId };
      for (const listener of listeners) listener(target);
    },
    subscribe(listener: (selected: ThreadTarget) => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export type HomeSelection = ReturnType<typeof createHomeSelection>;
