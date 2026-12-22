import { historyField } from "@codemirror/commands";
import type { EditorSelection, EditorState } from "@codemirror/state";
import { externalHistory, type ExternalHistory } from "./externalHistory.js";
import type { LineEndings } from "./markdownEditor.js";

export interface DocumentHistory {
  content: string;
  selection: EditorSelection;
  history: unknown;
  external: ExternalHistory;
  lineEndings: LineEndings;
}

const MAX_DOCUMENTS = 20;
const MAX_BYTES = 32 * 1024 * 1024;
export function createEditorHistory() {
  const documents = new Map<string, { snapshot: DocumentHistory; bytes: number }>();
  let bytes = 0;

  function snapshotBytes(snapshot: DocumentHistory): number {
    const pending: unknown[] = [snapshot];
    const seen = new Set<object>();
    let size = 0;
    while (pending.length && size <= MAX_BYTES) {
      const value = pending.pop();
      if (typeof value === "string") size += value.length * 2;
      else if (value && typeof value === "object") {
        if (seen.has(value)) continue;
        seen.add(value);
        size += 64;
        for (const key of Object.keys(value)) {
          size += key.length * 2 + 16;
          if (size > MAX_BYTES) break;
          pending.push((value as Record<string, unknown>)[key]);
        }
      } else size += 16;
    }
    return size;
  }

  function takeDocumentHistory(id: string): DocumentHistory | undefined {
    const entry = documents.get(id);
    if (!entry) return undefined;
    documents.delete(id);
    bytes -= entry.bytes;
    return entry.snapshot;
  }

  function rememberDocumentHistory(id: string, content: string, state: EditorState, lineEndings: LineEndings): void {
    const previous = documents.get(id);
    if (previous !== undefined) {
      documents.delete(id);
      bytes -= previous.bytes;
    }
    const snapshot: DocumentHistory = {
      content, selection: state.selection, history: state.field(historyField), external: state.field(externalHistory), lineEndings,
    };
    const size = snapshotBytes(snapshot);
    if (size > MAX_BYTES) return;
    documents.set(id, { snapshot, bytes: size });
    bytes += size;
    while (documents.size > MAX_DOCUMENTS || bytes > MAX_BYTES) {
      const oldest = documents.keys().next().value!;
      bytes -= documents.get(oldest)!.bytes;
      documents.delete(oldest);
    }
  }
  return { takeDocumentHistory, rememberDocumentHistory };
}

export type EditorHistory = ReturnType<typeof createEditorHistory>;
