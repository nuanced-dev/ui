import { undo, redo } from "@codemirror/commands";
import type { EditorView } from "@codemirror/view";
import { createRef } from "react";
import { createRoot } from "react-dom/client";
import { captureAnchor } from "../shared/commentAnchors.js";
import type { FileEditor, FileEditorHost, Passage } from "../shared/fileEditor.js";
import type { CommentMessage, CommentThread } from "../shared/types.js";
import { selectedPassage, type EditorThreads } from "./Editor.js";
import { FileEditor as FileEditorComponent } from "./FileEditor.js";

export function mountFileEditor(container: HTMLElement, host: FileEditorHost): FileEditor {
  const root = createRoot(container);
  const view = createRef<EditorView>();
  const fileId = host.fileId ?? crypto.randomUUID();
  let content = host.content;
  let list: CommentThread[] = [];

  function create(range: Passage, message: CommentMessage) {
    const text = content.replaceAll("\r\n", "\n");
    if (!Number.isSafeInteger(range.from) || !Number.isSafeInteger(range.to) ||
      range.from < 0 || range.to > text.length || !range.quote || text.slice(range.from, range.to) !== range.quote) {
      throw new Error("The passage changed. Select it again.");
    }
    const id = crypto.randomUUID();
    const anchor = captureAnchor(text, range, id);
    list = [...list, {
      id, anchor, quote: range.quote, source: "user", status: "open",
      messages: [message], version: 1, createdAt: message.at, updatedAt: message.at
    }];
    render();
    return id;
  }

  function update(id: string, change: (thread: CommentThread) => Partial<CommentThread>) {
    const thread = list.find(item => item.id === id);
    if (!thread || thread.status === "completed") return;
    const next = { ...thread, ...change(thread), version: thread.version + 1, updatedAt: new Date().toISOString() };
    list = list.map(item => item === thread ? next : item);
    render();
    if (next.status === "completed") host.finishReview?.(id);
  }

  function render() {
    const suggestions: EditorThreads = {
      list,
      getEditDisabledReason: host.getEditDisabledReason,
      verifyEdit: host.verifyEdit,
      drafts: host.drafts,
      onCreate: async ({ from, to, content }, text) => create({ from, to, quote: content.slice(from, to) },
        { from: "user", text, at: new Date().toISOString() }),
      onReply: async (id, text) => {
        update(id, thread => ({
          messages: [...thread.messages, { from: "user", text, at: new Date().toISOString() }]
        }));
        return true;
      },
      onEdit: (id, editId, status, quote) => update(id, thread => ({
        quote: quote ?? thread.quote,
        messages: thread.messages.map(message => message.edit?.id === editId
          ? { ...message, edit: { ...message.edit, status } } : message),
        status: "completed"
      })),
      onComplete: id => update(id, () => ({ status: "completed" })),
      onReanchor: () => undefined
    };
    root.render(<FileEditorComponent fileId={fileId} viewRef={view} diagrams={host.diagrams} styleNonce={host.styleNonce} content={content} suggestions={suggestions} onError={host.error} onChange={next => {
      content = next;
      host.change(next);
      render();
    }} />);
  }

  render();
  return {
    selection() {
      const editor = view.current;
      return editor ? selectedPassage(editor) : undefined;
    },
    suggest(passage, replacement) {
      return create(passage, {
        from: "agent", author: "Home", text: "Suggested revision", at: new Date().toISOString(),
        edit: { id: crypto.randomUUID(), find: passage.quote, replace: replacement, status: "pending" }
      });
    },
    history(action) {
      const editor = view.current;
      if (!editor) return false;
      editor.focus();
      return action === "undo" ? undo(editor) : redo(editor);
    },
    destroy() {
      root.unmount();
    }
  };
}
