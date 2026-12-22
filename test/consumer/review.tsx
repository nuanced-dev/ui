import { createRef } from "react";
import type { Root } from "react-dom/client";
import {
  captureAnchor, FileEditor, type CommentThread, type EditCandidate, type EditorDraftStore,
  type EditorDraftTarget, type EditorView, type Passage, type VerifyEdit,
} from "@nuanced/ui";

const quote = "Copy this paragraph.";
const replacement = "Keep this one.";
const at = "2000-01-01T00:00:00.000Z";
const reason = "This draft has changed. Reject the suggestion and select the passage again.";

export function createReview(root: Root, styleNonce: string) {
  const view = createRef<EditorView>();
  const scroll = createRef<HTMLDivElement>();
  const selections: (Passage | undefined)[] = [];
  const checks: Parameters<VerifyEdit>[] = [];
  const decisions: string[][] = [];
  const posts: string[] = [];
  const changes: [EditorDraftTarget, string][] = [];
  const held = new Map<string, string>();
  const drafts: EditorDraftStore = {
    read(target) { return held.get(JSON.stringify(target)); },
    write(target, text) {
      changes.push([target, text]);
      if (text) held.set(JSON.stringify(target), text);
      else held.delete(JSON.stringify(target));
    },
  };
  const policy = { stale: false, allow: true, fail: false, post: true, defer: false };
  let finish: (() => void) | undefined;
  let generation = 0;
  let fileId = "";
  let original = "";
  let content = "";
  let from = 0;
  let list: CommentThread[] = [];

  function disabled(candidate: EditCandidate) {
    if (policy.fail) throw new Error("Check unavailable");
    if (policy.stale || candidate.content !== original || candidate.range.from !== from ||
        candidate.range.to !== from + quote.length || candidate.threadId !== "thread" ||
        candidate.editId !== "suggestion" || candidate.replacement !== replacement) return reason;
  }
  function render() {
    root.render(<div className="review-host">
      <FileEditor key={generation} fileId={fileId} viewRef={view} scrollRef={scroll} content={content}
        styleNonce={styleNonce} onSelectionChange={passage => selections.push(passage)}
        onChange={next => { content = next; render(); }}
        suggestions={{
          list, drafts, contentHash: content === original ? "original" : "changed",
          getEditDisabledReason: candidate => disabled(candidate),
          verifyEdit(...args) { checks.push(args); return policy.allow; },
          onEdit(id, edit, decision) { decisions.push([id, edit, decision]); list = []; render(); },
          async onCreate(range, text) { posts.push(text); return policy.post ? "new" : undefined; },
          async onReply(id, text) {
            posts.push(text);
            if (policy.defer) await new Promise<void>(resolve => { finish = resolve; });
            return policy.post;
          },
          onComplete() {}, onReanchor() {},
        }} />
    </div>);
  }
  function open(count: number, index: number, file = "document") {
    generation++;
    fileId = file;
    content = original = Array(count).fill(quote).join("\n\n");
    from = (quote.length + 2) * index;
    list = [{
      id: "thread", quote, status: "open", source: "user", version: 1, createdAt: at, updatedAt: at,
      anchor: captureAnchor(content, { from, to: from + quote.length }, "original"),
      messages: [{ from: "agent", text: "Review this change", at,
        edit: { id: "suggestion", find: quote, replace: replacement, status: "pending" } }],
    }];
    render();
  }
  return {
    open, render, view, scroll, checks, decisions, policy, posts, selections, changes,
    finish() { policy.defer = false; finish?.(); finish = undefined; },
    edited: () => content, saved: () => [...held.values()],
  };
}
