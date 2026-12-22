import { redo, undo } from "@codemirror/commands";
import { EditorView } from "@codemirror/view";
import { documentLinkLabel, followLink, linkSupport } from "./editorLinks.js";
import { followsHeadingLink, isFragmentLink, jumpToHeading } from "./headingAnchors.js";
import { CELL_DOCUMENT_LINK, cellChange, cellOffset, cellSource, fillCell, parseTable, sameCellText, type TableModel } from "./editorTableModel.js";

interface EditingCell {
  row: number;
  column: number;
  cell: HTMLElement;
}

interface TableSession {
  view: EditorView;
  container: HTMLElement;
  model: TableModel | null;
  table: HTMLTableElement | null;
  editing: EditingCell | null;
  linkOrigin: string | undefined;
  switching: boolean;
  composing: boolean;
}

const EDITING_CLASS = "md-table-cell-editing";
const sessions = new WeakMap<HTMLElement, TableSession>();

export function editingTableCell(): HTMLElement | null {
  const active = document.activeElement;
  return active instanceof HTMLElement && active.classList.contains(EDITING_CLASS) ? active : null;
}

export function runTableCellHistory(command: "undo" | "redo"): boolean {
  const cell = editingTableCell();
  const editor = cell?.closest<HTMLElement>(".cm-editor");
  const view = editor ? EditorView.findFromDOM(editor) : null;
  if (!view) return false;
  (command === "undo" ? undo : redo)(view);
  return true;
}

export function selectTableCell(cell: HTMLElement): void {
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(cell);
  selection.removeAllRanges();
  selection.addRange(range);
}

function jumpToCellEdge(cell: HTMLElement, direction: -1 | 1, extend: boolean): void {
  const selection = window.getSelection();
  const text = cell.firstChild;
  if (!selection) return;
  const node = text instanceof Text ? text : cell;
  const offset = direction < 0 || !(text instanceof Text) ? 0 : text.length;
  if (extend && selection.rangeCount) selection.extend(node, offset);
  else selection.collapse(node, offset);
}

function canEdit(view: EditorView): boolean {
  return !view.state.readOnly && view.state.facet(EditorView.editable);
}

function linkOrigin(view: EditorView): string | undefined {
  return view.state.facet(linkSupport)?.origin;
}

function fill(session: TableSession, cell: HTMLElement, model: TableModel, row: number, column: number): void {
  fillCell(cell, model, row, column, (url) => documentLinkLabel(session.view.state, url));
}

function buildTable(session: TableSession): void {
  const { container, model } = session;
  if (!model) return;
  const table = document.createElement("table");
  const head = table.appendChild(document.createElement("thead"));
  const body = table.appendChild(document.createElement("tbody"));
  model.rows.forEach((_, row) => {
    const line = (row ? body : head).appendChild(document.createElement("tr"));
    for (let column = 0; column < model.columns; column += 1) {
      const cell = line.appendChild(document.createElement(row ? "td" : "th"));
      const align = model.alignments[column];
      if (align) cell.style.textAlign = align;
      cell.dataset.row = String(row);
      cell.dataset.column = String(column);
      cell.dataset.offset = String(cellOffset(model, row, column));
      fill(session, cell, model, row, column);
    }
  });
  session.table = table;
  container.replaceChildren(table);
}

function cellAt(session: TableSession, row: number, column: number): HTMLElement | null {
  return session.table?.querySelector<HTMLElement>(`[data-row="${row}"][data-column="${column}"]`) ?? null;
}

function freezeColumns(session: TableSession): void {
  const { table, container } = session;
  if (!table || table.dataset.frozen) return;
  const header = table.rows[0];
  const width = table.getBoundingClientRect().width;
  const available = container.clientWidth;
  if (!header || !width || !available) return;
  const group = document.createElement("colgroup");
  for (const cell of Array.from(header.cells)) {
    const col = group.appendChild(document.createElement("col"));
    col.style.width = `${(cell.getBoundingClientRect().width / width) * 100}%`;
  }
  table.prepend(group);
  table.style.width = `${Math.min(100, (width / available) * 100)}%`;
  table.style.tableLayout = "fixed";
  table.dataset.frozen = "true";
}

function thawColumns(session: TableSession): void {
  const { table } = session;
  if (!table?.dataset.frozen) return;
  table.querySelector("colgroup")?.remove();
  table.style.removeProperty("width");
  table.style.removeProperty("table-layout");
  delete table.dataset.frozen;
}

function writtenText(shown: ParentNode): string {
  shown.querySelectorAll<HTMLElement>(`.${CELL_DOCUMENT_LINK}`).forEach((label) => {
    label.textContent = label.dataset.url ?? "";
  });
  return shown.textContent ?? "";
}

function textOffset(cell: HTMLElement, node: Node, offset: number): number {
  const range = document.createRange();
  range.setStart(cell, 0);
  range.setEnd(node, offset);
  return writtenText(range.cloneContents()).length;
}

function sourceOffset(source: string, rendered: string, offset: number): number {
  let at = 0;
  let matched = 0;
  while (matched < offset && at < source.length) {
    if (source[at] === rendered[matched]) matched += 1;
    at += 1;
  }
  return at;
}

function placeCaret(cell: HTMLElement, offset: number): void {
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  const text = cell.firstChild;
  if (text instanceof Text) range.setStart(text, Math.max(0, Math.min(offset, text.length)));
  else range.setStart(cell, 0);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
}

function caretOffset(cell: HTMLElement): number | null {
  const selection = window.getSelection();
  if (!selection?.rangeCount || !selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  if (!cell.contains(range.startContainer)) return null;
  return textOffset(cell, range.startContainer, range.startOffset);
}

function startEditing(session: TableSession, row: number, column: number, caret: number | "end"): void {
  const { model } = session;
  const cell = cellAt(session, row, column);
  if (!model || !cell) return;
  freezeColumns(session);
  const text = cellSource(model, row, column);
  cell.textContent = text;
  cell.contentEditable = "plaintext-only";
  cell.spellcheck = true;
  cell.classList.add(EDITING_CLASS);
  session.editing = { row, column, cell };
  cell.focus({ preventScroll: true });
  placeCaret(cell, caret === "end" ? text.length : caret);
  cell.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function stopEditing(session: TableSession): void {
  const { editing, model } = session;
  if (!editing) return;
  session.editing = null;
  editing.cell.removeAttribute("contenteditable");
  editing.cell.classList.remove(EDITING_CLASS);
  if (model) fill(session, editing.cell, model, editing.row, editing.column);
}

function finishEditing(session: TableSession): void {
  stopEditing(session);
  thawColumns(session);
}

function moveTo(session: TableSession, row: number, column: number, caret: number | "end"): void {
  session.switching = true;
  try {
    stopEditing(session);
    startEditing(session, row, column, caret);
  } finally {
    session.switching = false;
  }
}

function leaveTable(session: TableSession, direction: -1 | 1): boolean {
  const { view, container, model } = session;
  if (!model) return false;
  const from = view.posAtDOM(container);
  const { doc } = view.state;
  const anchor = direction < 0 ? doc.lineAt(from).from - 1 : doc.lineAt(from + model.source.length).to + 1;
  if (anchor < 0 || anchor > doc.length) return false;
  session.switching = true;
  try {
    finishEditing(session);
    view.focus();
    view.dispatch({ selection: { anchor }, userEvent: "select", scrollIntoView: true });
  } finally {
    session.switching = false;
  }
  return true;
}

function writeCell(session: TableSession): void {
  const { editing, model, view, container } = session;
  if (!editing || !model || !canEdit(view)) return;
  const change = cellChange(model, editing.row, editing.column, editing.cell.textContent ?? "");
  if (!change) return;
  const base = view.posAtDOM(container);
  view.dispatch({ changes: { from: base + change.from, to: base + change.to, insert: change.insert }, userEvent: "input.type" });
}

function onEdgeLine(cell: HTMLElement, direction: -1 | 1): boolean {
  const selection = window.getSelection();
  if (!selection?.rangeCount) return true;
  const caret = selection.getRangeAt(0).cloneRange();
  caret.collapse(direction < 0);
  const rect = caret.getClientRects()[0];
  if (!rect) return true;
  const style = getComputedStyle(cell);
  const line = parseFloat(style.lineHeight) || rect.height || 16;
  const bounds = cell.getBoundingClientRect();
  return direction < 0
    ? rect.top - (bounds.top + parseFloat(style.paddingTop)) < line / 2
    : bounds.bottom - parseFloat(style.paddingBottom) - rect.bottom < line / 2;
}

function moveVertically(session: TableSession, direction: -1 | 1): void {
  const { editing, model } = session;
  if (!editing || !model) return;
  const row = editing.row + direction;
  if (row < 0 || row >= model.rows.length) leaveTable(session, direction);
  else moveTo(session, row, editing.column, direction < 0 ? "end" : 0);
}

function moveAcross(session: TableSession, direction: -1 | 1, caret: "start" | "end"): void {
  const { editing, model } = session;
  if (!editing || !model) return;
  const index = editing.row * model.columns + editing.column + direction;
  if (index < 0 || index >= model.rows.length * model.columns) {
    leaveTable(session, direction);
    return;
  }
  moveTo(session, Math.floor(index / model.columns), index % model.columns, caret === "end" ? "end" : 0);
}

function onKeyDown(session: TableSession, event: KeyboardEvent): void {
  const { editing } = session;
  if (!editing || event.target !== editing.cell || event.isComposing || session.composing) return;
  const mod = event.metaKey || event.ctrlKey;
  const key = event.key;
  let handled = true;
  if (mod && !event.altKey && key.toLowerCase() === "z") (event.shiftKey ? redo : undo)(session.view);
  else if (event.ctrlKey && !event.metaKey && key.toLowerCase() === "y") redo(session.view);
  else if (event.metaKey && !event.altKey && !event.shiftKey && key.toLowerCase() === "a") selectTableCell(editing.cell);
  else if (event.metaKey && !event.ctrlKey && !event.altKey && (key === "ArrowUp" || key === "ArrowDown")) jumpToCellEdge(editing.cell, key === "ArrowUp" ? -1 : 1, event.shiftKey);
  else if (key === "Escape") finishEditing(session);
  else if (key === "Tab" && !mod && !event.altKey) moveAcross(session, event.shiftKey ? -1 : 1, "end");
  else if (key === "Enter" && !mod && !event.altKey) moveVertically(session, event.shiftKey ? -1 : 1);
  else if ((key === "ArrowUp" || key === "ArrowDown") && !mod && !event.altKey && !event.shiftKey) {
    const direction = key === "ArrowUp" ? -1 : 1;
    if (onEdgeLine(editing.cell, direction)) moveVertically(session, direction);
    else handled = false;
  } else if ((key === "ArrowLeft" || key === "ArrowRight") && !mod && !event.altKey && !event.shiftKey) {
    const offset = caretOffset(editing.cell);
    const length = editing.cell.textContent?.length ?? 0;
    if (key === "ArrowLeft" && offset === 0) moveAcross(session, -1, "end");
    else if (key === "ArrowRight" && offset === length) moveAcross(session, 1, "start");
    else handled = false;
  } else handled = false;
  if (!handled) return;
  event.preventDefault();
  event.stopPropagation();
}

function onMouseDown(session: TableSession, event: MouseEvent): void {
  if (event.button !== 0) return;
  const target = event.target instanceof Element ? event.target : null;
  if (session.editing && target && session.editing.cell.contains(target)) return;
  event.preventDefault();
  const cell = target?.closest<HTMLElement>("[data-offset]") ?? null;
  const url = target?.closest<HTMLElement>("[data-url]")?.dataset.url;
  const { view, container } = session;
  if (!event.shiftKey && !event.altKey && followLink(view, url, "table")) return;
  if (followsHeadingLink(event, view.state) && isFragmentLink(url) && jumpToHeading(view, url)) return;
  if (!cell || !canEdit(view) || !session.model) {
    const anchor = view.posAtDOM(container) + (cell ? Number(cell.dataset.offset) : 0);
    view.focus();
    view.dispatch({ selection: { anchor }, userEvent: "select" });
    return;
  }
  const point = document.caretRangeFromPoint?.(event.clientX, event.clientY);
  const rendered = point && cell.contains(point.startContainer) ? textOffset(cell, point.startContainer, point.startOffset) : null;
  const row = Number(cell.dataset.row);
  const column = Number(cell.dataset.column);
  const source = cellSource(session.model, row, column);
  moveTo(session, row, column, rendered === null ? "end" : sourceOffset(source, writtenText(cell.cloneNode(true) as HTMLElement), rendered));
}

function onFocusOut(session: TableSession, event: FocusEvent): void {
  if (session.switching || !session.editing || event.target !== session.editing.cell) return;
  if (session.composing) {
    session.composing = false;
    writeCell(session);
  }
  finishEditing(session);
}

function onBeforeInput(session: TableSession, event: InputEvent): void {
  if (!session.editing || event.target !== session.editing.cell) return;
  if (event.inputType === "insertParagraph" || event.inputType === "insertLineBreak" || event.inputType.startsWith("format")) event.preventDefault();
}

function onPaste(session: TableSession, event: ClipboardEvent): void {
  if (!session.editing || event.target !== session.editing.cell) return;
  event.preventDefault();
  const text = event.clipboardData?.getData("text/plain") ?? "";
  document.execCommand("insertText", false, text.replace(/\s*(\r?\n|\r)\s*/g, " "));
}

export function mountTable(container: HTMLElement, source: string, view: EditorView): void {
  const session: TableSession = { view, container, model: parseTable(source), table: null, editing: null, linkOrigin: linkOrigin(view), switching: false, composing: false };
  sessions.set(container, session);
  if (!session.model) {
    container.textContent = source;
    return;
  }
  buildTable(session);
  container.addEventListener("mousedown", (event) => onMouseDown(session, event));
  container.addEventListener("keydown", (event) => onKeyDown(session, event));
  container.addEventListener("focusout", (event) => onFocusOut(session, event));
  container.addEventListener("beforeinput", (event) => onBeforeInput(session, event));
  container.addEventListener("paste", (event) => onPaste(session, event));
  container.addEventListener("compositionstart", () => {
    session.composing = true;
  });
  container.addEventListener("compositionend", () => {
    session.composing = false;
    writeCell(session);
  });
  container.addEventListener("input", () => {
    if (!session.composing) writeCell(session);
  });
}

function sameShape(table: HTMLTableElement | null, model: TableModel): boolean {
  return !!table && table.rows.length === model.rows.length && Array.from(table.rows).every((row) => row.cells.length === model.columns);
}

export function refreshTable(container: HTMLElement, source: string, view: EditorView): boolean {
  const session = sessions.get(container);
  const model = parseTable(source);
  if (!session || !session.model || !model) return false;
  const previous = session.model;
  const relabelled = session.linkOrigin !== linkOrigin(view);
  session.view = view;
  session.model = model;
  session.linkOrigin = linkOrigin(view);
  const { editing } = session;
  if (editing && sameShape(session.table, model)) {
    session.table!.querySelectorAll<HTMLElement>("[data-row]").forEach((cell) => {
      const row = Number(cell.dataset.row);
      const column = Number(cell.dataset.column);
      cell.dataset.offset = String(cellOffset(model, row, column));
      if (cell !== editing.cell && (relabelled || cellSource(previous, row, column) !== cellSource(model, row, column))) fill(session, cell, model, row, column);
    });
    if (!session.composing && !sameCellText(model, editing.row, editing.column, editing.cell.textContent ?? "")) {
      editing.cell.textContent = cellSource(model, editing.row, editing.column);
      placeCaret(editing.cell, editing.cell.textContent.length);
    }
    return true;
  }
  const caret = editing ? caretOffset(editing.cell) : null;
  session.switching = true;
  try {
    session.editing = null;
    buildTable(session);
    if (editing && editing.row < model.rows.length && editing.column < model.columns) startEditing(session, editing.row, editing.column, caret ?? "end");
  } finally {
    session.switching = false;
  }
  return true;
}
