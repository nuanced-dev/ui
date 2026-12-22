import { syntaxTree } from "@codemirror/language";
import { EditorSelection, StateEffect, StateField, type ChangeDesc, type EditorState, type Extension } from "@codemirror/state";
import { Decoration, EditorView, keymap, showTooltip, type Tooltip, type TooltipView } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";

interface Span {
  from: number;
  to: number;
}

interface LinkDraft {
  shown: Span;
  whole: Span;
  quote: string;
  destination?: Span;
  initial: string;
  removable: boolean;
  tooltip: Tooltip;
}

const openDraft = StateEffect.define<LinkDraft>();
const closeDraft = StateEffect.define<null>();
const draftMark = Decoration.mark({ class: "md-link-draft" });

function moved(span: Span, changes: ChangeDesc): Span {
  const from = changes.mapPos(span.from, 1);
  return { from, to: Math.max(from, changes.mapPos(span.to, -1)) };
}

export const linkDraft = StateField.define<LinkDraft | null>({
  create: () => null,
  update(draft, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(openDraft)) return effect.value;
      if (effect.is(closeDraft)) return null;
    }
    if (!draft || !transaction.docChanged) return draft;
    const whole = moved(draft.whole, transaction.changes);
    if (transaction.state.sliceDoc(whole.from, whole.to) !== draft.quote) return null;
    const shown = moved(draft.shown, transaction.changes);
    return {
      ...draft,
      whole,
      shown,
      destination: draft.destination && moved(draft.destination, transaction.changes),
      tooltip: { ...draft.tooltip, pos: shown.from, end: shown.to },
    };
  },
  provide: (field) => [
    showTooltip.from(field, (draft) => draft?.tooltip ?? null),
    EditorView.decorations.from(field, (draft) => (draft && draft.shown.to > draft.shown.from ? Decoration.set(draftMark.range(draft.shown.from, draft.shown.to)) : Decoration.none)),
  ],
});

function balanced(text: string, open: string, close: string): boolean {
  let depth = 0;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character === "\\") index += 1;
    else if (character === open) depth += 1;
    else if (character === close && (depth -= 1) < 0) return false;
  }
  return depth === 0;
}

export function typedLink(raw: string): string | undefined {
  const text = raw.trim();
  if (!text) return undefined;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text) || /^(mailto|tel):/i.test(text) || /^[#/]|^\.\.?\//.test(text)) return text;
  if (/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(text)) return `mailto:${text}`;
  if (/^localhost(:\d+)?(\/|$)/i.test(text)) return `http://${text}`;
  if (/^[^\s/]+\.[^\s/]+/.test(text)) return `https://${text}`;
  return text;
}

export function linkDestination(url: string): string {
  const spaced = url.replace(/\s/g, "%20").replace(/</g, "%3C").replace(/>/g, "%3E");
  return balanced(spaced, "(", ")") ? spaced : spaced.replace(/\(/g, "%28").replace(/\)/g, "%29");
}

export function linkLabel(text: string): string {
  return balanced(text, "[", "]") ? text : text.replace(/\\?[[\]]/g, (match) => (match.length === 2 ? match : `\\${match}`));
}

function insertedLink(url: string): string {
  const destination = linkDestination(url);
  return /^https?:\/\//i.test(url) ? destination : `[${linkLabel(url)}](${destination})`;
}

function unwrapped(text: string): string {
  return text.startsWith("<") && text.endsWith(">") ? text.slice(1, -1) : text;
}

type DraftTarget = Omit<LinkDraft, "tooltip">;

function existingLink(state: EditorState, from: number, to: number): DraftTarget | "blocked" | undefined {
  for (const side of [1, -1] as const) {
    for (let node: SyntaxNode | null = syntaxTree(state).resolveInner(from, side); node; node = node.parent) {
      if (node.from > from || node.to < to) continue;
      if (node.name === "Image") return "blocked";
      if (node.name === "Link") {
        const url = node.getChild("URL");
        const marks = node.getChildren("LinkMark");
        if (!url || marks.length < 2) return "blocked";
        const whole = { from: node.from, to: node.to };
        return { shown: { from: marks[0].to, to: marks[1].from }, whole, quote: state.sliceDoc(whole.from, whole.to), destination: { from: url.from, to: url.to }, initial: unwrapped(state.sliceDoc(url.from, url.to)), removable: true };
      }
      if (node.name === "URL" && node.parent?.name !== "Link" && node.parent?.name !== "Image") {
        if (node.parent?.name === "LinkReference") return "blocked";
        const whole = { from: node.from, to: node.to };
        const quote = state.sliceDoc(whole.from, whole.to);
        return { shown: whole, whole, quote, destination: whole, initial: quote, removable: false };
      }
    }
  }
  return undefined;
}

function draftTarget(state: EditorState): DraftTarget | undefined {
  if (state.readOnly) return undefined;
  const { from, to } = state.selection.main;
  const existing = existingLink(state, from, to);
  if (existing === "blocked") return undefined;
  if (existing) return existing;
  const quote = state.sliceDoc(from, to);
  if (/[\r\n]/.test(quote)) return undefined;
  const whole = { from, to };
  return { shown: whole, whole, quote, initial: "", removable: false };
}

function cancelLink(view: EditorView, refocus: boolean): void {
  if (view.state.field(linkDraft, false)) view.dispatch({ effects: closeDraft.of(null) });
  if (refocus) view.focus();
}

function replaceAndClose(view: EditorView, draft: LinkDraft, span: Span, insert: string): void {
  const changes = view.state.changes({ from: span.from, to: span.to, insert });
  view.dispatch({
    changes,
    selection: EditorSelection.cursor(changes.mapPos(draft.whole.to, 1)),
    effects: closeDraft.of(null),
    userEvent: "input.link",
    scrollIntoView: true,
  });
  view.focus();
}

function applyLink(view: EditorView, raw: string): void {
  const draft = view.state.field(linkDraft, false);
  if (!draft) return;
  const url = typedLink(raw);
  if (!url) return cancelLink(view, true);
  const text = view.state.sliceDoc(draft.whole.from, draft.whole.to);
  if (draft.destination) replaceAndClose(view, draft, draft.destination, linkDestination(url));
  else replaceAndClose(view, draft, draft.whole, text ? `[${linkLabel(text)}](${linkDestination(url)})` : insertedLink(url));
}

function removeLink(view: EditorView): void {
  const draft = view.state.field(linkDraft, false);
  if (!draft?.removable) return;
  replaceAndClose(view, draft, draft.whole, view.state.sliceDoc(draft.shown.from, draft.shown.to));
}

function linkForm(view: EditorView, target: DraftTarget): TooltipView {
  const editing = Boolean(target.destination);
  const form = document.createElement("form");
  form.className = "link-editor";
  form.noValidate = true;
  form.setAttribute("role", "dialog");
  form.setAttribute("aria-label", editing ? "Edit link" : "Add link");
  const input = form.appendChild(document.createElement("input"));
  input.type = "text";
  input.inputMode = "url";
  input.placeholder = "Paste or type a link";
  input.value = target.initial;
  input.spellcheck = false;
  input.autocomplete = "off";
  input.autocapitalize = "off";
  input.setAttribute("aria-label", "Link address");
  const apply = form.appendChild(document.createElement("button"));
  apply.type = "submit";
  apply.className = "link-editor-apply";
  apply.textContent = "Apply";
  const enable = () => { apply.disabled = !typedLink(input.value); };
  enable();
  input.addEventListener("input", enable);
  if (target.removable) {
    const remove = form.appendChild(document.createElement("button"));
    remove.type = "button";
    remove.className = "link-editor-remove";
    remove.textContent = "Remove link";
    remove.addEventListener("click", () => removeLink(view));
  }
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    applyLink(view, input.value);
  });
  form.addEventListener("keydown", (event) => {
    if (event.isComposing || (event.key !== "Escape" && !(event.key === "Enter" && event.target === input))) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Enter") applyLink(view, input.value);
    else cancelLink(view, true);
  });
  const leftForm = (next: EventTarget | null) => !(next instanceof Node && form.contains(next));
  form.addEventListener("focusout", (event) => {
    if (!leftForm(event.relatedTarget)) return;
    setTimeout(() => {
      if (form.isConnected && document.hasFocus() && leftForm(document.activeElement)) cancelLink(view, false);
    });
  });
  const pressedOutside = (event: PointerEvent) => {
    if (form.isConnected && leftForm(event.target)) cancelLink(view, false);
  };
  document.addEventListener("pointerdown", pressedOutside, true);
  return {
    dom: form,
    mount() {
      input.focus();
      input.select();
    },
    destroy() {
      document.removeEventListener("pointerdown", pressedOutside, true);
    },
  };
}

export function editLink(view: EditorView): boolean {
  const target = draftTarget(view.state);
  if (!target) return false;
  const tooltip: Tooltip = { pos: target.shown.from, end: target.shown.to, above: false, arrow: false, create: (editor) => linkForm(editor, target) };
  view.dispatch({ effects: openDraft.of({ ...target, tooltip }) });
  return true;
}

export const linkEditing: Extension = [linkDraft, keymap.of([{ key: "Mod-k", run: editLink }])];
