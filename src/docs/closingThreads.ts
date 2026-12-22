import { useEffect, useRef, useState } from "react";
import type { CommentThread } from "../shared/types.js";

export type ClosingState = "shown" | "fading";
export type ClosingThreads = ReadonlyMap<string, ClosingState>;

const CLOSING_LINGER_MS = 3200;
const CLOSING_FADE_MS = 300;
const NO_THREADS: CommentThread[] = [];

function closedByReply(before: CommentThread | undefined, after: CommentThread): boolean {
  return before?.status === "open"
    && after.status === "completed"
    && after.messages.length > before.messages.length
    && after.messages.at(-1)?.from === "agent";
}

function nextClosing(current: ClosingThreads, before: CommentThread[], after: CommentThread[]): ClosingThreads {
  const prior = new Map(before.map((thread) => [thread.id, thread]));
  const next = new Map<string, ClosingState>();
  for (const thread of after) {
    if (thread.status !== "completed") continue;
    const state = current.get(thread.id) ?? (closedByReply(prior.get(thread.id), thread) ? "shown" : undefined);
    if (state) next.set(thread.id, state);
  }
  return next.size === current.size && [...next].every(([id, state]) => current.get(id) === state) ? current : next;
}

export function useClosingThreads(documentId: string | undefined, list: CommentThread[] | undefined): ClosingThreads {
  const threads = list ?? NO_THREADS;
  const [seen, setSeen] = useState({ documentId, threads });
  const [closing, setClosing] = useState<ClosingThreads>(() => new Map());
  let current = closing;
  if (seen.documentId !== documentId || seen.threads !== threads) {
    current = seen.documentId === documentId ? nextClosing(closing, seen.threads, threads) : closing.size ? new Map() : closing;
    setSeen({ documentId, threads });
    if (current !== closing) setClosing(current);
  }
  const timers = useRef(new Map<string, number[]>());
  useEffect(() => {
    for (const [id, handles] of timers.current) {
      if (closing.has(id)) continue;
      handles.forEach((handle) => window.clearTimeout(handle));
      timers.current.delete(id);
    }
    for (const id of closing.keys()) {
      if (timers.current.has(id)) continue;
      const update = (state?: ClosingState) => setClosing((now) => {
        if (!now.has(id)) return now;
        const next = new Map(now);
        if (state) next.set(id, state);
        else next.delete(id);
        return next;
      });
      timers.current.set(id, [
        window.setTimeout(() => update("fading"), CLOSING_LINGER_MS),
        window.setTimeout(() => update(), CLOSING_LINGER_MS + CLOSING_FADE_MS),
      ]);
    }
  }, [closing]);
  useEffect(() => () => {
    for (const handles of timers.current.values()) handles.forEach((handle) => window.clearTimeout(handle));
    timers.current.clear();
  }, []);
  return current;
}
