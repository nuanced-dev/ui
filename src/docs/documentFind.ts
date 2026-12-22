import { closeSearchPanel, getSearchQuery, openSearchPanel, search, searchPanelOpen, SearchQuery, setSearchQuery } from "@codemirror/search";
import { EditorSelection, Prec, type EditorState, type Extension } from "@codemirror/state";
import { EditorView, keymap, type Panel, type ViewUpdate } from "@codemirror/view";
import type { FindCommand } from "../shared/commands.js";

const MATCH_LIMIT = 1000;
const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
const nextShortcut = mac ? "⌘G" : "Ctrl+G";
const previousShortcut = mac ? "⇧⌘G" : "Ctrl+Shift+G";

function icon(path: string): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "icon");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.4");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const line = document.createElementNS("http://www.w3.org/2000/svg", "path");
  line.setAttribute("d", path);
  svg.append(line);
  return svg;
}

function button(label: string, path: string, run: () => void): HTMLButtonElement {
  const element = document.createElement("button");
  element.type = "button";
  element.className = "icon-button";
  element.setAttribute("aria-label", label);
  element.title = label;
  element.append(icon(path));
  element.addEventListener("mousedown", (event) => event.preventDefault());
  element.addEventListener("click", run);
  return element;
}

type Match = { from: number; to: number };

function matchPosition(state: EditorState): { current?: number; total: number; capped: boolean } {
  const query = getSearchQuery(state);
  if (!query.valid) return { total: 0, capped: false };
  const { from, to } = state.selection.main;
  const cursor = query.getCursor(state);
  let total = 0;
  let current: number | undefined;
  for (let next = cursor.next(); !next.done; next = cursor.next()) {
    total += 1;
    if (next.value.from === from && next.value.to === to) current = total;
    if (total >= MATCH_LIMIT && next.value.from >= from) return { current, total, capped: !cursor.next().done };
  }
  return { current, total, capped: false };
}

function matchLabel(state: EditorState): string {
  if (!getSearchQuery(state).search) return "";
  const { current, total, capped } = matchPosition(state);
  if (!total) return "No matches";
  const count = `${total}${capped ? "+" : ""}`;
  return current ? `${current} of ${count}` : `${count} ${total === 1 && !capped ? "match" : "matches"}`;
}

function firstMatchFrom(state: EditorState, query: SearchQuery, position: number): Match | undefined {
  const cursor = query.getCursor(state);
  for (let next = cursor.next(); !next.done; next = cursor.next()) if (next.value.from >= position) return next.value;
  return undefined;
}

function lastMatchBefore(state: EditorState, query: SearchQuery, position: number): Match | undefined {
  const cursor = query.getCursor(state, 0, position);
  let last: Match | undefined;
  for (let next = cursor.next(); !next.done; next = cursor.next()) last = next.value;
  return last;
}

function selectMatch(view: EditorView, match: Match, query?: SearchQuery): void {
  view.dispatch({
    selection: EditorSelection.single(match.from, match.to),
    effects: [...(query ? [setSearchQuery.of(query)] : []), EditorView.scrollIntoView(match.from, { y: "center" })],
    userEvent: "select.search",
  });
}

function step(view: EditorView, forward: boolean): void {
  const { state } = view;
  const query = getSearchQuery(state);
  if (!query.valid) return;
  const { from, to } = state.selection.main;
  const match = forward
    ? firstMatchFrom(state, query, to) ?? firstMatchFrom(state, query, 0)
    : lastMatchBefore(state, query, from) ?? lastMatchBefore(state, query, state.doc.length);
  if (match) selectMatch(view, match);
}

function findPanel(view: EditorView): Panel {
  const dom = document.createElement("div");
  dom.className = "document-find";
  dom.setAttribute("role", "search");
  dom.setAttribute("aria-label", "Find in document");
  const field = document.createElement("label");
  field.className = "document-find-field";
  field.append(icon("M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 1 0 0-13M16 16l4.5 4.5"));
  const input = document.createElement("input");
  input.type = "text";
  input.placeholder = "Find in document";
  input.setAttribute("aria-label", "Find in document");
  input.setAttribute("main-field", "true");
  input.spellcheck = false;
  input.autocomplete = "off";
  const count = document.createElement("span");
  count.className = "document-find-count";
  count.setAttribute("aria-live", "polite");
  field.append(input, count);
  const previous = button(`Previous match (${previousShortcut})`, "m6 15 6-6 6 6", () => step(view, false));
  const next = button(`Next match (${nextShortcut})`, "m6 9 6 6 6-6", () => step(view, true));
  const close = button("Close find (Esc)", "m6 6 12 12M6 18 18 6", () => closeSearchPanel(view));
  dom.append(field, previous, next, close);

  const sync = (state: EditorState) => {
    const query = getSearchQuery(state);
    if (input.value !== query.search) input.value = query.search;
    count.textContent = matchLabel(state);
    const empty = !query.valid;
    previous.disabled = empty;
    next.disabled = empty;
  };
  input.addEventListener("input", () => {
    const query = new SearchQuery({ search: input.value, literal: true });
    const match = query.valid ? firstMatchFrom(view.state, query, view.state.selection.main.from) ?? firstMatchFrom(view.state, query, 0) : undefined;
    if (match) selectMatch(view, match, query);
    else view.dispatch({ effects: setSearchQuery.of(query) });
  });
  input.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.isComposing) return;
    event.preventDefault();
    step(view, !event.shiftKey);
  });
  dom.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    closeSearchPanel(view);
  });
  sync(view.state);
  return {
    dom,
    top: true,
    mount: () => input.select(),
    update: (update: ViewUpdate) => {
      if (update.docChanged || update.selectionSet || getSearchQuery(update.startState) !== getSearchQuery(update.state)) sync(update.state);
    },
  };
}

export const documentFind: Extension = [
  search({ top: true, literal: true, createPanel: findPanel }),
  Prec.high(keymap.of([{ key: "Escape", run: closeSearchPanel }])),
];

function documentEditor(): EditorView | null {
  if (document.querySelector("dialog[open], [aria-modal=true], .modal-backdrop")) return null;
  const focused = document.activeElement?.closest<HTMLElement>(".editor .cm-editor");
  const target = focused ?? document.querySelector<HTMLElement>(".editor .cm-editor");
  if (!target || target.closest("[inert], [hidden]") || !target.getClientRects().length) return null;
  return EditorView.findFromDOM(target);
}

export function runFindCommand(command: FindCommand): boolean {
  const view = documentEditor();
  if (!view) return false;
  if (command === "find" || !searchPanelOpen(view.state)) {
    const previous = getSearchQuery(view.state);
    openSearchPanel(view);
    if (getSearchQuery(view.state).search.includes("\n")) {
      view.dispatch({ effects: setSearchQuery.of(previous.search.includes("\n") ? new SearchQuery({ search: "", literal: true }) : previous) });
    }
  }
  if (command !== "find") step(view, command === "find-next");
  return true;
}
