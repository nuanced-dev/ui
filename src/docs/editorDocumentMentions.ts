import { syntaxTree } from "@codemirror/language";
import { Prec, StateEffect, StateField, type EditorState, type Extension, type Transaction } from "@codemirror/state";
import type { SyntaxNode } from "@lezer/common";
import { EditorView, keymap, showTooltip, type Tooltip, type TooltipView, type ViewUpdate } from "@codemirror/view";
import { documentMentionMarkdown, type MentionDocument } from "../shared/documentMentions.js";
import { matchingDocuments, mentionQuery } from "../shared/mentions.js";
import { linkSupport } from "./editorLinkSupport.js";

const MAX_SHOWN = 6;
const MAX_UNFILTERED = 5;
const NOT_MENTIONABLE = new Set(["InlineCode", "CodeText", "FencedCode", "CodeBlock", "Link", "URL", "Autolink", "Image", "HTMLTag", "HTMLBlock", "LinkReference", "Comment"]);

interface MentionMenu {
  listId: string;
  from: number;
  to: number;
  query: string;
  matches: MentionDocument[];
  active: number;
  tooltip: Tooltip;
}

interface MentionState {
  menu: MentionMenu | null;
  dismissedAt?: number;
}

const moveActive = StateEffect.define<number>();
const dismissMenu = StateEffect.define<null>();

let menus = 0;

function typedQuery(state: EditorState): { from: number; to: number; query: string } | undefined {
  if (state.readOnly) return undefined;
  const { main } = state.selection;
  if (!main.empty || state.selection.ranges.length > 1) return undefined;
  const line = state.doc.lineAt(main.head);
  const typed = mentionQuery(line.text.slice(0, main.head - line.from), main.head - line.from);
  if (!typed) return undefined;
  const from = line.from + typed.from;
  for (let node: SyntaxNode | null = syntaxTree(state).resolveInner(from, 1); node; node = node.parent) {
    if (NOT_MENTIONABLE.has(node.name)) return undefined;
  }
  return { from, to: main.head, query: typed.query };
}

function matchesFor(state: EditorState, query: string): MentionDocument[] {
  const source = state.facet(linkSupport)?.mentionables?.();
  if (!source) return [];
  return matchingDocuments(source.documents, query, source.currentRepoId).slice(0, query.trim() ? MAX_SHOWN : MAX_UNFILTERED);
}

function nextMenu(previous: MentionMenu | null, transaction: Transaction, dismissedAt: number | undefined): MentionMenu | null {
  const { state } = transaction;
  const typed = typedQuery(state);
  if (!typed || typed.from === dismissedAt) return null;
  const continuing = previous && transaction.changes.mapPos(previous.from, 1) === typed.from;
  if (!continuing && !transaction.isUserEvent("input.type")) return null;
  const matches = matchesFor(state, typed.query);
  if (!matches.length) return null;
  if (continuing && previous) {
    const sameList = previous.query === typed.query;
    const active = sameList ? previous.active : 0;
    return { ...previous, ...typed, matches, active, tooltip: previous.from === typed.from ? previous.tooltip : { ...previous.tooltip, pos: typed.from } };
  }
  const listId = `document-mentions-${++menus}`;
  return { listId, ...typed, matches, active: 0, tooltip: { pos: typed.from, above: false, arrow: false, create: (view) => mentionList(view) } };
}

export const documentMentionMenu = StateField.define<MentionState>({
  create: () => ({ menu: null }),
  update(value, transaction) {
    let dismissedAt = value.dismissedAt === undefined ? undefined : transaction.changes.mapPos(value.dismissedAt, -1);
    let menu = value.menu;
    for (const effect of transaction.effects) {
      if (effect.is(dismissMenu)) {
        dismissedAt = menu?.from ?? dismissedAt;
        return { menu: null, dismissedAt };
      }
      if (effect.is(moveActive) && menu) menu = { ...menu, active: (menu.active + effect.value + menu.matches.length) % menu.matches.length };
    }
    if (!transaction.docChanged && !transaction.selection) return menu === value.menu ? value : { menu, dismissedAt };
    const next = nextMenu(menu, transaction, dismissedAt);
    if (dismissedAt !== undefined && !typedQuery(transaction.state)) dismissedAt = undefined;
    return { menu: next, dismissedAt };
  },
  provide: (field) => [
    showTooltip.from(field, (value) => value.menu?.tooltip ?? null),
    EditorView.contentAttributes.compute([field], (state): Record<string, string> => {
      const menu = state.field(field).menu;
      return menu
        ? { "aria-autocomplete": "list", "aria-expanded": "true", "aria-controls": menu.listId, "aria-activedescendant": `${menu.listId}-${menu.active}` }
        : { "aria-autocomplete": "list" };
    }),
  ],
});

function menuOf(state: EditorState): MentionMenu | null {
  return state.field(documentMentionMenu, false)?.menu ?? null;
}

export function insertDocumentMention(view: EditorView, document: MentionDocument): boolean {
  const menu = menuOf(view.state);
  if (!menu) return false;
  const link = documentMentionMarkdown(document);
  const spaced = view.state.sliceDoc(menu.to, menu.to + 1) === " " ? link : `${link} `;
  view.dispatch({
    changes: { from: menu.from, to: menu.to, insert: spaced },
    selection: { anchor: menu.from + link.length + 1 },
    userEvent: "input.link",
    scrollIntoView: true,
  });
  return true;
}

function svgIcon(): SVGSVGElement {
  const namespace = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(namespace, "svg");
  for (const [name, value] of Object.entries({ class: "icon", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "1.4", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) svg.setAttribute(name, value);
  for (const d of ["M6 3h8l4 4v14H6Z", "M14 3v5h4M9 12h6M9 16h6"]) svg.appendChild(document.createElementNS(namespace, "path")).setAttribute("d", d);
  return svg;
}

function optionElement(view: EditorView, menu: MentionMenu, document_: MentionDocument, index: number): HTMLLIElement {
  const option = document.createElement("li");
  option.id = `${menu.listId}-${index}`;
  option.setAttribute("role", "option");
  option.setAttribute("aria-selected", String(index === menu.active));
  option.className = `mention-option is-document${index === menu.active ? " is-active" : ""}`;
  const mark = option.appendChild(document.createElement("span"));
  mark.className = "mention-document-mark";
  mark.setAttribute("aria-hidden", "true");
  mark.appendChild(svgIcon());
  const title = option.appendChild(document.createElement("span"));
  title.className = "mention-name";
  title.textContent = document_.title;
  const project = option.appendChild(document.createElement("span"));
  project.className = "mention-login";
  project.textContent = document_.project;
  option.addEventListener("mousedown", (event) => {
    event.preventDefault();
    insertDocumentMention(view, document_);
  });
  option.addEventListener("mousemove", () => {
    const current = menuOf(view.state);
    if (current && current.active !== index) view.dispatch({ effects: moveActive.of(index - current.active) });
  });
  return option;
}

function mentionList(view: EditorView): TooltipView {
  const dom = document.createElement("div");
  dom.className = "document-mention-menu";
  const list = dom.appendChild(document.createElement("ul"));
  list.className = "mention-list";
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", "Link a document");
  let shown: MentionMenu | null = null;
  const render = (state: EditorState) => {
    const menu = menuOf(state);
    if (!menu || menu === shown) return;
    shown = menu;
    list.id = menu.listId;
    list.replaceChildren(...menu.matches.map((document_, index) => optionElement(view, menu, document_, index)));
    list.children[menu.active]?.scrollIntoView({ block: "nearest" });
  };
  render(view.state);
  return { dom, update: (update: ViewUpdate) => render(update.state) };
}

function whenOpen(run: (view: EditorView, menu: MentionMenu) => void) {
  return (view: EditorView) => {
    const menu = menuOf(view.state);
    if (!menu || view.composing) return false;
    run(view, menu);
    return true;
  };
}

const mentionKeys = Prec.highest(
  keymap.of([
    { key: "ArrowDown", run: whenOpen((view) => view.dispatch({ effects: moveActive.of(1) })) },
    { key: "ArrowUp", run: whenOpen((view) => view.dispatch({ effects: moveActive.of(-1) })) },
    { key: "Enter", run: whenOpen((view, menu) => insertDocumentMention(view, menu.matches[menu.active]!)) },
    { key: "Tab", run: whenOpen((view, menu) => insertDocumentMention(view, menu.matches[menu.active]!)) },
    { key: "Escape", run: whenOpen((view) => view.dispatch({ effects: dismissMenu.of(null) })) },
  ]),
);

export const documentMentions: Extension = [
  documentMentionMenu,
  mentionKeys,
  EditorView.focusChangeEffect.of((state, focusing) => (!focusing && menuOf(state) ? dismissMenu.of(null) : null)),
];
