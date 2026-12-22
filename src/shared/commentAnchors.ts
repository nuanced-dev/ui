import { quoteMatches, type Span } from "./editScope.js";
import type { CommentAnchor, CommentThread } from "./types.js";

export const anchorDocument = (content: string) => content.replace(/\r\n/g, "\n");

export const PASSAGE_CHANGED = "The passage changed while you were writing. Select it again to post your comment.";

const CONTEXT_CHARS = 100;
const CONFIDENT_CONTEXT_CHARS = 40;

export type PassageLookup = { status: "found"; span: Span } | { status: "missing" } | { status: "ambiguous"; matches: number };

export function captureAnchor(content: string, range: Span, contentHash: string): CommentAnchor {
  const doc = anchorDocument(content);
  const text = doc.slice(range.from, range.to);
  return { from: range.from, to: range.to, text, before: doc.slice(Math.max(0, range.from - CONTEXT_CHARS), range.from), after: doc.slice(range.to, range.to + CONTEXT_CHARS), contentHash, ...(quoteMatches(doc, text).length === 1 ? { unique: true } : {}) };
}

function sharedSuffix(left: string, right: string): number {
  let count = 0;
  while (count < left.length && count < right.length && left[left.length - 1 - count] === right[right.length - 1 - count]) count += 1;
  return count;
}

function sharedPrefix(left: string, right: string): number {
  let count = 0;
  while (count < left.length && count < right.length && left[count] === right[count]) count += 1;
  return count;
}

function confidentMatch(doc: string, matches: Span[], saved: Pick<CommentAnchor, "before" | "after">): Span | undefined {
  const scored = matches
    .map((span) => ({ span, context: sharedSuffix(saved.before, doc.slice(Math.max(0, span.from - CONTEXT_CHARS), span.from)) + sharedPrefix(saved.after, doc.slice(span.to, span.to + CONTEXT_CHARS)) }))
    .sort((left, right) => right.context - left.context);
  const [best, next] = scored;
  const enough = Math.min(CONFIDENT_CONTEXT_CHARS, saved.before.length + saved.after.length);
  return best.context > 0 && best.context >= enough && best.context > 2 * (next?.context ?? 0) ? best.span : undefined;
}

export function locatePassage(content: string, thread: Pick<CommentThread, "quote" | "anchor">, contentHash?: string): PassageLookup {
  const doc = anchorDocument(content);
  const saved = thread.anchor;
  if (saved && !saved.gone && contentHash !== undefined && contentHash === saved.contentHash && doc.slice(saved.from, saved.to) === saved.text) return { status: "found", span: { from: saved.from, to: saved.to } };
  const matches = quoteMatches(doc, saved?.text || thread.quote);
  if (!matches.length) return { status: "missing" };
  if (matches.length === 1 && (!saved || saved.unique)) return { status: "found", span: matches[0] };
  if (!saved) return { status: "ambiguous", matches: matches.length };
  const best = confidentMatch(doc, matches, saved);
  return best ? { status: "found", span: best } : { status: "ambiguous", matches: matches.length };
}

export function recoverAnchor(content: string, thread: Pick<CommentThread, "quote" | "anchor">, contentHash?: string): Span | undefined {
  const found = locatePassage(content, thread, contentHash);
  return found.status === "found" ? found.span : undefined;
}
