import type { EditDisabledReason, VerifyEdit } from "../shared/fileEditor.js";
import { convertMarkdownToMdx } from "../shared/mdx/convert.js";
import { suggestionPreview, previewClass, type PreviewPart } from "./suggestionPreview.js";
import { captureAnchor, recoverAnchor } from "../shared/commentAnchors.js";
import { pendingEdit } from "../shared/commentEdits.js";
import { EditorSelection, Facet, StateEffect, StateField, type Extension, type Range, type Text } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { exactMatches, inLocalScope, locateEdit } from "../shared/editScope.js";
import type { CommentThread, EditProposal, LostPassage } from "../shared/types.js";

export type ThreadVariant = "margin" | "quiet";

export interface Anchor {
  thread: CommentThread;
  from: number;
  to: number;
  gone: boolean;
  deletedText?: string;
  lost?: LostPassage;
}

type Chunk = { kind: "delete"; from: number; to: number } | { kind: "insert"; at: number; text: string; preview: PreviewPart[] };

export interface PendingEdit {
  threadId: string;
  edit: EditProposal;
  at?: { from: number; to: number };
  range?: { from: number; to: number };
  insert: string;
  chunks: Chunk[];
  applied?: boolean;
  disabledReason?: string;
}

interface EditPolicy {
  getEditDisabledReason?: EditDisabledReason;
  readOnly?: boolean;
}

interface State extends EditPolicy {
  anchors: Anchor[];
  edits: PendingEdit[];
  variant: ThreadVariant;
  active?: string;
  flash?: { from: number; to: number };
  accepted: ReadonlySet<string>;
}

export const setThreads = StateEffect.define<EditPolicy & { threads: CommentThread[]; variant: ThreadVariant; contentHash?: string }>();
const disableEdit = StateEffect.define<{ threadId: string; editId: string; reason: string }>();
export const setActiveThread = StateEffect.define<string | undefined>();
const setFlash = StateEffect.define<{ from: number; to: number } | undefined>();
const markAccepted = StateEffect.define<string>();
const acceptedKey = (threadId: string, editId: string) => `${threadId}\n${editId}`;

export const editActions = Facet.define<{ accept: (threadId: string, editId: string) => void; reject: (threadId: string, editId: string) => void }, { accept: (threadId: string, editId: string) => void; reject: (threadId: string, editId: string) => void } | undefined>({ combine: (values) => values[0] });

export const threadLayout = Facet.define<(tops: Map<string, number>) => void, ((tops: Map<string, number>) => void) | undefined>({ combine: (values) => values[0] });

const plain = (text: string) => text.replace(/[*_`]/g, "").replace(/\s+/g, " ").trim();

const MAX_DIFF_CELLS = 40_000;

function findAt(doc: string, text: string, at: { from: number; to: number }): { from: number; to: number } | undefined {
  return exactMatches(doc, text).find((found) => found.from <= at.to && found.to >= at.from);
}

const tokens = (text: string) => text.match(/\s+|[\p{L}\p{N}'’-]+|[^\s\p{L}\p{N}]/gu) ?? [];

export function diffEdit(find: string, replace: string): Array<{ kind: "equal" | "delete" | "insert"; text: string }> {
  const a = tokens(find);
  const b = tokens(replace);
  if (a.length * b.length > MAX_DIFF_CELLS) return [{ kind: "delete", text: find }, { kind: "insert", text: replace }];
  const table = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  }
  const parts: Array<{ kind: "equal" | "delete" | "insert"; text: string }> = [];
  const push = (kind: "equal" | "delete" | "insert", text: string) => {
    const last = parts.at(-1);
    if (last?.kind === kind) last.text += text;
    else parts.push({ kind, text });
  };
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      push("equal", a[i++]);
      j++;
    } else if (j < b.length && (i >= a.length || table[i][j + 1] >= table[i + 1][j])) push("insert", b[j++]);
    else push("delete", a[i++]);
  }
  const merged: typeof parts = [];
  let removed = "";
  let added = "";
  const flush = () => {
    if (removed) merged.push({ kind: "delete", text: removed });
    if (added) merged.push({ kind: "insert", text: added });
    removed = added = "";
  };
  parts.forEach((part, index) => {
    const between = (removed || added) && index < parts.length - 1 && /^(\s+|[^\s\p{L}\p{N}]{1,2})$/u.test(part.text);
    if (part.kind === "delete") removed += part.text;
    else if (part.kind === "insert") added += part.text;
    else if (between) {
      removed += part.text;
      added += part.text;
    } else {
      flush();
      merged.push(part);
    }
  });
  flush();
  parts.splice(0, parts.length, ...merged);
  const kept = parts.filter((part) => part.kind === "equal" && part.text.trim()).reduce((sum, part) => sum + part.text.length, 0);
  const changes = parts.filter((part) => part.kind !== "equal").length;
  if (changes > 4 && kept < find.length * 0.4) return [{ kind: "delete", text: find }, { kind: "insert", text: replace }];
  return parts;
}

function pendingOf(thread: CommentThread): EditProposal | undefined {
  return thread.status === "open" ? pendingEdit(thread) : undefined;
}

function insertFor(edit: EditProposal): string {
  const lead = /^\s*/.exec(edit.find)![0];
  const trail = /\s*$/.exec(edit.find)![0];
  let text = edit.replace;
  if (lead && text.startsWith(lead)) text = text.slice(lead.length);
  if (trail && text.endsWith(trail)) text = text.slice(0, text.length - trail.length);
  return text;
}

const spaced = (text: string) => text.replace(/\s+/g, " ").trim();
const sameText = (left: string, right: string) => spaced(left.replace(/\\([<{])/g, "$1")) === spaced(right.replace(/\\([<{])/g, "$1"));

function alreadyApplied(doc: string, at: { from: number; to: number }, insert: string): boolean {
  return exactMatches(doc, insert).some((found) => found.from <= at.from && found.to >= at.to);
}

function placeEdit(doc: Text, threadId: string, edit: EditProposal, at: { from: number; to: number } | undefined, anchor: Anchor | undefined): PendingEdit {
  let insert = insertFor(edit);
  const text = at && anchor && !anchor.gone ? doc.toString() : "";
  const beside = at && anchor && !anchor.gone && inLocalScope(text, at, anchor);
  if (!at || !beside || !sameText(doc.sliceString(at.from, at.to), edit.find)) return { threadId, edit, at, insert, chunks: [] };
  if (spaced(doc.sliceString(at.from, at.to)) !== spaced(edit.find)) insert = convertMarkdownToMdx(insert).text;
  if (alreadyApplied(text, at, insert)) return { threadId, edit, at, insert, chunks: [], applied: true };
  const chunks: Chunk[] = [];
  let position = at.from;
  let proposedPosition = at.from;
  const preview = suggestionPreview(text.slice(0, at.from) + insert + text.slice(at.to));
  for (const part of diffEdit(doc.sliceString(at.from, at.to), insert)) {
    if (part.kind === "insert") chunks.push({ kind: "insert", at: position, text: part.text, preview: preview(proposedPosition, proposedPosition + part.text.length) });
    else {
      if (part.kind === "delete") chunks.push({ kind: "delete", from: position, to: position + part.text.length });
      position += part.text.length;
    }
    if (part.kind !== "delete") proposedPosition += part.text.length;
  }
  return { threadId, edit, at, range: at, insert, chunks };
}

function lostPassage(doc: string, from: number, to: number): LostPassage {
  const { text, before, after, unique } = captureAnchor(doc, { from, to }, "");
  return { text, before, after, ...(unique ? { unique } : {}) };
}

function retry(doc: Text, anchor: Anchor): Anchor {
  const found = recoverAnchor(doc.toString(), { quote: anchor.thread.quote, anchor: anchor.lost ? { ...anchor.lost, from: 0, to: 0, contentHash: "", gone: true } : anchor.thread.anchor });
  return found ? { thread: anchor.thread, ...found, gone: false } : anchor;
}

function resolve(doc: Text, thread: CommentThread, previous?: Anchor, contentHash?: string): Anchor {
  const placed = thread.anchor && !thread.anchor.gone && !thread.detached;
  const movedByService = placed && previous?.gone && (previous.thread.detached || previous.thread.anchor?.gone || thread.anchor!.contentHash !== previous.thread.anchor?.contentHash);
  if (previous && !movedByService) return previous.gone ? retry(doc, { ...previous, thread }) : { ...previous, thread };
  const found = recoverAnchor(doc.toString(), thread, contentHash);
  if (found) return { thread, ...found, gone: false };
  return previous ? retry(doc, { ...previous, thread }) : { thread, from: 0, to: 0, gone: true };
}

function besidePassage(doc: Text, edit: EditProposal, anchor: Anchor | undefined): { from: number; to: number } | undefined {
  if (!anchor || anchor.gone) return undefined;
  const found = locateEdit(doc.toString(), edit.find, anchor);
  return typeof found === "object" ? found : undefined;
}

function editsFor(doc: Text, anchors: Anchor[], previous: PendingEdit[]): PendingEdit[] {
  return anchors.flatMap((anchor) => {
    const edit = pendingOf(anchor.thread);
    if (!edit) return [];
    const placed = previous.find((candidate) => candidate.threadId === anchor.thread.id && candidate.edit.id === edit.id && candidate.edit.find === edit.find && candidate.edit.replace === edit.replace);
    return [placeEdit(doc, anchor.thread.id, edit, placed ? placed.at : besidePassage(doc, edit, anchor), anchor)];
  });
}

function disabledReason(pending: PendingEdit, doc: Text, check?: EditDisabledReason): string | undefined {
  if (!pending.range || !check) return;
  const fallback = "This edit can’t be verified. Reject it and select the passage again.";
  try {
    const reason = check({
      threadId: pending.threadId, editId: pending.edit.id,
      range: { ...pending.range }, content: doc.toString(), replacement: pending.insert,
    });
    if (reason === undefined) return;
    return typeof reason === "string" && reason.trim() ? reason : fallback;
  } catch {
    return fallback;
  }
}

export const threadState = StateField.define<State>({
  create: () => ({ anchors: [], edits: [], variant: "margin", accepted: new Set() }),
  update(value, tr) {
    let { anchors, edits, variant, active, flash, accepted, getEditDisabledReason, readOnly } = value;
    if (tr.docChanged) {
      const external = tr.isUserEvent("external");
      let previousText: string | undefined;
      const before = () => (previousText ??= tr.startState.doc.toString());
      anchors = anchors.map((anchor) => {
        if (anchor.gone) {
          const from = tr.changes.mapPos(anchor.from, -1);
          const to = tr.changes.mapPos(anchor.from, 1);
          const restored = !external && anchor.deletedText && to > from ? exactMatches(tr.state.doc.sliceString(from, to), anchor.deletedText) : [];
          if (restored.length === 1) return { thread: anchor.thread, from: from + restored[0].from, to: from + restored[0].to, gone: false };
          return retry(tr.state.doc, { ...anchor, from, to: from, deletedText: external ? undefined : anchor.deletedText });
        }
        if (external) {
          const lost = lostPassage(before(), anchor.from, anchor.to);
          return retry(tr.state.doc, { thread: anchor.thread, from: 0, to: 0, gone: true, lost });
        }
        const from = tr.changes.mapPos(anchor.from, 1);
        const to = tr.changes.mapPos(anchor.to, -1);
        if (to > from) return { ...anchor, from, to };
        const start = tr.changes.mapPos(anchor.from, -1);
        const end = tr.changes.mapPos(anchor.to, 1);
        if (end > start && tr.state.doc.sliceString(start, end).trim()) return { ...anchor, from: start, to: end };
        const lost = lostPassage(before(), anchor.from, anchor.to);
        return retry(tr.state.doc, { thread: anchor.thread, from, to: from, gone: true, deletedText: lost.text, lost });
      });
      edits = edits.map((pending) => {
        const anchor = anchors.find((candidate) => candidate.thread.id === pending.threadId);
        if (pending.at && !external) {
          const from = tr.changes.mapPos(pending.at.from, 1);
          const at = { from, to: Math.max(from, tr.changes.mapPos(pending.at.to, -1)) };
          return placeEdit(tr.state.doc, pending.threadId, pending.edit, sameText(tr.state.doc.sliceString(at.from, at.to), pending.edit.find) ? at : findAt(tr.state.doc.toString(), pending.edit.find, at) ?? at, anchor);
        }
        return placeEdit(tr.state.doc, pending.threadId, pending.edit, besidePassage(tr.state.doc, pending.edit, anchor), anchor);
      });
      flash = flash && { from: tr.changes.mapPos(flash.from, 1), to: tr.changes.mapPos(flash.to, -1) };
    }
    for (const effect of tr.effects) {
      if (effect.is(setThreads)) {
        variant = effect.value.variant;
        getEditDisabledReason = effect.value.getEditDisabledReason;
        readOnly = effect.value.readOnly;
        anchors = effect.value.threads.map((thread) => resolve(tr.state.doc, thread, anchors.find((anchor) => anchor.thread.id === thread.id), effect.value.contentHash));
        edits = editsFor(tr.state.doc, anchors, edits);
        if (active && !anchors.some((anchor) => anchor.thread.id === active)) active = undefined;
      }
      if (effect.is(setActiveThread)) active = effect.value;
      if (effect.is(setFlash)) flash = effect.value;
      if (effect.is(markAccepted)) accepted = new Set([...accepted, effect.value]);
    }
    if (edits !== value.edits && (getEditDisabledReason || tr.state.readOnly)) {
      edits = edits.map(edit => ({
        ...edit,
        disabledReason: disabledReason(edit, tr.state.doc, getEditDisabledReason) ??
          (edit.range && tr.state.readOnly ? "This document is read-only." : undefined),
      }));
    }
    for (const effect of tr.effects) {
      if (effect.is(disableEdit)) {
        const { threadId, editId, reason } = effect.value;
        edits = edits.map(edit => edit.threadId === threadId && edit.edit.id === editId
          ? { ...edit, disabledReason: reason } : edit);
      }
    }
    const acceptedHere = (pending: PendingEdit) => accepted.has(acceptedKey(pending.threadId, pending.edit.id));
    if (accepted.size && edits.some((pending) => acceptedHere(pending) && (pending.range || !pending.applied))) {
      edits = edits.map((pending) => (acceptedHere(pending) ? { threadId: pending.threadId, edit: pending.edit, at: pending.at, insert: pending.insert, chunks: [], applied: true } : pending));
    }
    if (anchors === value.anchors && edits === value.edits && variant === value.variant && active === value.active && flash === value.flash && accepted === value.accepted) return value;
    return { anchors, edits, variant, active, flash, accepted, getEditDisabledReason, readOnly };
  },
  provide: (field) => EditorView.decorations.from(field, (value) => decorations(value)),
});

class Insertion extends WidgetType {
  constructor(readonly preview: PreviewPart[], readonly threadId: string, readonly on: boolean) {
    super();
  }
  eq(other: Insertion) {
    return JSON.stringify(other.preview) === JSON.stringify(this.preview) && other.threadId === this.threadId && other.on === this.on;
  }
  toDOM() {
    const span = document.createElement("span");
    span.className = `sg-ins${this.on ? " is-active" : ""}`;
    span.dataset.thread = this.threadId;
    for (const part of this.preview) {
      const fragment = document.createElement("span");
      fragment.className = previewClass(part);
      fragment.textContent = part.text.replace(/\\([<{])/g, "$1");
      span.append(fragment);
    }
    return span;
  }
  ignoreEvent() {
    return false;
  }
}

let nextReasonId = 0;

class EditControls extends WidgetType {
  constructor(readonly threadId: string, readonly editId: string, readonly reason?: string) {
    super();
  }
  eq(other: EditControls) {
    return other.threadId === this.threadId && other.editId === this.editId && other.reason === this.reason;
  }
  toDOM(view: EditorView) {
    const box = document.createElement("span");
    box.className = "sg-edit-controls";
    box.dataset.thread = this.threadId;
    box.contentEditable = "false";
    const explanation = document.createElement("span");
    if (this.reason) {
      explanation.id = `sg-edit-reason-${++nextReasonId}`;
      explanation.className = "sg-edit-reason";
      explanation.setAttribute("role", "status");
      explanation.textContent = this.reason;
    }
    const button = (label: string, className: string, run: () => void) => {
      const element = document.createElement("button");
      element.type = "button";
      element.className = className;
      element.textContent = label;
      element.setAttribute("aria-label", `${label} edit`);
      if (this.reason) element.setAttribute("aria-describedby", explanation.id);
      element.addEventListener("mousedown", (event) => event.preventDefault());
      element.addEventListener("click", (event) => {
        event.preventDefault();
        if (!element.disabled && element.isConnected) run();
      });
      return element;
    };
    const actions = view.state.facet(editActions);
    const accept = button("Accept", "sg-edit-accept tactile-button tactile-success", () => actions?.accept(this.threadId, this.editId));
    accept.disabled = Boolean(this.reason);
    box.append(accept, button("Reject", "sg-edit-reject tactile-button tactile-raised", () => actions?.reject(this.threadId, this.editId)));
    if (this.reason) box.append(explanation);
    return box;
  }
  ignoreEvent() {
    return true;
  }
}

function decorations({ anchors, edits, variant, active, flash, readOnly }: State): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  for (const anchor of anchors) {
    if (anchor.gone || anchor.thread.status !== "open") continue;
    const id = anchor.thread.id;
    const on = active === id;
    if (variant !== "quiet" || on) {
      ranges.push(Decoration.mark({ class: `sg-anchor${on ? " is-active" : ""}`, attributes: { "data-thread": id } }).range(anchor.from, anchor.to));
    }
  }
  for (const pending of edits) {
    if (!pending.range) continue;
    const on = active === pending.threadId;
    for (const chunk of pending.chunks) {
      if (chunk.kind === "delete" && chunk.to > chunk.from) ranges.push(Decoration.mark({ class: `sg-del${on ? " is-active" : ""}`, attributes: { "data-thread": pending.threadId } }).range(chunk.from, chunk.to));
      if (chunk.kind === "insert") ranges.push(Decoration.widget({ widget: new Insertion(chunk.preview, pending.threadId, on), side: 1 }).range(chunk.at));
    }
    if (!readOnly) {
      const widget = new EditControls(pending.threadId, pending.edit.id, pending.disabledReason);
      ranges.push(Decoration.widget({ widget, side: 2 }).range(pending.range.to));
    }
  }
  if (flash && flash.to > flash.from) ranges.push(Decoration.mark({ class: "sg-flash" }).range(flash.from, flash.to));
  return Decoration.set(ranges, true);
}

const layoutReporter = ViewPlugin.fromClass(class {
  private last = "";
  constructor(view: EditorView) {
    this.measure(view);
  }
  update(update: ViewUpdate) {
    if (update.docChanged || update.geometryChanged || update.viewportChanged || update.startState.field(threadState) !== update.state.field(threadState)) {
      this.measure(update.view);
    }
  }
  measure(view: EditorView) {
    const report = view.state.facet(threadLayout);
    if (!report) return;
    view.requestMeasure({
      read: (view) => {
        const tops = new Map<string, number>();
        for (const anchor of view.state.field(threadState).anchors) {
          if (anchor.gone) continue;
          tops.set(anchor.thread.id, view.lineBlockAt(anchor.from).top);
        }
        return tops;
      },
      write: (tops) => {
        const key = JSON.stringify([...tops]);
        if (key === this.last) return;
        this.last = key;
        report(tops);
      },
    });
  }
});

export function threads(layout: (tops: Map<string, number>) => void, actions: { accept: (threadId: string, editId: string) => void; reject: (threadId: string, editId: string) => void }): Extension {
  return [threadState, threadLayout.of(layout), editActions.of(actions), layoutReporter];
}

export function anchorOf(view: EditorView, id: string): Anchor | undefined {
  return view.state.field(threadState).anchors.find((anchor) => anchor.thread.id === id);
}

export function pendingEditOf(view: EditorView, id: string): PendingEdit | undefined {
  return view.state.field(threadState).edits.find((edit) => edit.threadId === id);
}

function anchorText(text: string): string {
  const line = text.split("\n").map((part) => part.replace(/^\s*(#+\s+|[-*+]\s+(\[[ xX]\]\s+)?|\d+[.)]\s+)/, "").trim()).find(Boolean) ?? "";
  return line.split(/\s+/).slice(0, 12).join(" ");
}

export function acceptEdit(view: EditorView, id: string, editId: string, verify?: VerifyEdit): { quote: string } | undefined {
  const pending = pendingEditOf(view, id);
  if (!pending?.range || pending.edit.id !== editId) return undefined;
  const state = view.state;
  const { from, to } = pending.range;
  const { insert } = pending;
  const review = state.field(threadState);
  if (state.readOnly || review.readOnly || pending.disabledReason) return undefined;
  const reason = disabledReason(pending, state.doc, review.getEditDisabledReason);
  if (!view.dom.isConnected || view.state !== state) return;
  if (reason) {
    view.dispatch({ effects: disableEdit.of({ threadId: id, editId, reason }) });
    return;
  }
  if (verify && verify(id, { from, to }, state.doc.toString(), insert) !== true) return;
  if (!view.dom.isConnected || view.state !== state) return;
  const anchor = anchorOf(view, id);
  const changes = view.state.changes(pending.chunks.map((chunk) => (chunk.kind === "delete" ? { from: chunk.from, to: chunk.to } : { from: chunk.at, insert: chunk.text })));
  view.dispatch({
    changes,
    selection: EditorSelection.cursor(from + insert.length),
    effects: [setFlash.of({ from, to: from + insert.length }), markAccepted.of(acceptedKey(id, editId))],
    userEvent: "input.suggestion",
    scrollIntoView: true,
  });
  setTimeout(() => {
    if (view.dom.isConnected) view.dispatch({ effects: setFlash.of(undefined) });
  }, 1600);
  if (anchor && !anchor.gone) {
    const start = changes.mapPos(anchor.from, -1);
    const end = changes.mapPos(anchor.to, 1);
    const text = view.state.doc.sliceString(start, end).split("\n").map((line) => line.trim()).find(Boolean);
    if (text) return { quote: text };
  }
  return { quote: anchorText(insert) || pending.edit.find };
}

export function movedAnchors(view: EditorView): Array<{ threadId: string; quote: string }> {
  return view.state.field(threadState).anchors.flatMap((anchor) => {
    if (anchor.gone) return [];
    const text = view.state.doc.sliceString(anchor.from, anchor.to);
    return text.trim() && plain(text) !== plain(anchor.thread.quote.replace(/^#+\s*/, "")) ? [{ threadId: anchor.thread.id, quote: text }] : [];
  });
}
