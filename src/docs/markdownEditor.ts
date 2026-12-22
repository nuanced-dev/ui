import { defaultKeymap, history, historyField, historyKeymap, isolateHistory, redo, selectAll, undo } from "@codemirror/commands";
import { deleteMarkupBackward, markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree, getIndentUnit, indentString, syntaxTree } from "@codemirror/language";
import { Compartment, countColumn, EditorSelection, EditorState, Facet, Prec, RangeSet, StateEffect, Text, Transaction, type ChangeSpec, type Extension, type Line, type Range, type StateCommand, type TransactionSpec } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  GutterMarker,
  gutter,
  ViewPlugin,
  WidgetType,
  keymap,
  placeholder,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import type { EditCommand } from "../shared/commands.js";
import { documentFind, runFindCommand } from "./documentFind.js";
import { documentChanges } from "../shared/documentChanges.js";
import type { DocumentHistory } from "./editorHistory.js";
import { externalHistory, protectExternalHistory } from "./externalHistory.js";
import { documentLinkWidget, links, linkSupport, linkTarget, openLinks } from "./editorLinks.js";
import { insertImage, isLocalImage } from "./editorImages.js";
import { mediaWidget } from "./editorVideos.js";
import { canRemoveMedia, mediaControls } from "./editorMediaControls.js";
import { reveal, setComposing, setFocused, setPointer } from "./editorReveal.js";
import { editingTableCell, runTableCellHistory, selectTableCell } from "./editorTableCells.js";
import { renderedTables } from "./editorTables.js";
import { continueListMarkup, TaskCheckbox, taskLabel, taskMarker, toggleSelectedTasks } from "./editorTasks.js";
import { MDX_ESM, MDX_JSX, mdxSyntax } from "../shared/mdx/syntax.js";

export { imageDropZone, images, insertImage, type ImageSupport } from "./editorImages.js";
export { videoSupport, type VideoSupport } from "./editorVideos.js";
export { mediaControls, type ExpandedImage, type MediaControls } from "./editorMediaControls.js";
export { setLinkSupport, type LinkSupport } from "./editorLinks.js";

export type DocumentFormat = "markdown" | "mdx";
const documentFormat = Facet.define<DocumentFormat, DocumentFormat>({ combine: (values) => values[0] ?? "markdown" });
const formatConfig = new Compartment();

function formatExtension(format: DocumentFormat): Extension {
  return [documentFormat.of(format), markdown({ base: markdownLanguage, addKeymap: false, pasteURLAsLink: false, extensions: format === "mdx" ? [mdxSyntax] : [] })];
}

export function setDocumentFormat(format: DocumentFormat): StateEffect<unknown> {
  return formatConfig.reconfigure(formatExtension(format));
}

class Bullet extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const span = document.createElement("span");
    span.className = "md-bullet";
    span.textContent = "•";
    return span;
  }
}

class HeadingMarker extends GutterMarker {
  constructor(readonly level: number, readonly active: boolean) {
    super();
  }
  eq(other: HeadingMarker) {
    return other.level === this.level && other.active === this.active;
  }
  toDOM() {
    const span = document.createElement("span");
    span.className = `md-heading-marker md-h${this.level}${this.active ? " md-heading-active" : ""}`;
    span.title = `Heading ${this.level}`;
    span.appendChild(document.createElement("span")).textContent = "#".repeat(this.level);
    return span;
  }
}

const hidden = Decoration.replace({});
const bullet = Decoration.replace({ widget: new Bullet() });
const mark = (className: string) => Decoration.mark({ class: className });
const line = (className: string, attributes?: Record<string, string>) => Decoration.line({ class: className, attributes });
const syntax = mark("md-mark");

const INLINE_STYLES: Record<string, string> = {
  Emphasis: "md-em",
  StrongEmphasis: "md-strong",
  Strikethrough: "md-strike",
};
const INLINE_MARKS = new Set(["EmphasisMark", "StrikethroughMark"]);

function activeLines(state: EditorState): { first: number; last: number } | undefined {
  if (!state.field(reveal).focused) return undefined;
  const { doc } = state;
  const head = state.selection.main.head;
  let block: SyntaxNode | null = syntaxTree(state).resolveInner(head, -1);
  while (block?.parent && block.parent.name !== "Document") block = block.parent;
  const span = block && block.name !== "Document" && block.from <= head && block.to >= head ? block : undefined;
  return { first: doc.lineAt(span ? span.from : head).number, last: doc.lineAt(span ? span.to : head).number };
}

function gutterHeadingMark(state: EditorState, lineFrom: number): SyntaxNode | null {
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(lineFrom, 1);
  while (node && !node.name.startsWith("ATXHeading")) node = node.parent;
  const mark = node?.firstChild;
  return mark?.name === "HeaderMark" && mark.from === lineFrom ? mark : null;
}

function buildDecorations(view: EditorView): { decorations: DecorationSet; headings: RangeSet<GutterMarker> } {
  const { state } = view;
  const { doc } = state;
  const { points } = state.field(reveal);
  const shows = (from: number, to: number) => points.some((point) => from <= point && point <= to);
  const spaced = (to: number) => (doc.sliceString(to, to + 1) === " " ? to + 1 : to);
  const active = activeLines(state);
  const mdx = state.facet(documentFormat) === "mdx";
  const followable = Boolean(state.facet(linkSupport));
  const media = { remove: canRemoveMedia(state), expand: Boolean(state.facet(mediaControls)) };
  const decorations: Range<Decoration>[] = [];
  const headings: Range<GutterMarker>[] = [];
  const add = (from: number, to: number, decoration: Decoration) => {
    if (to <= from) return;
    if (decoration.point && doc.lineAt(from).number !== doc.lineAt(to).number) decoration = syntax;
    decorations.push(decoration.range(from, to));
  };
  const lines = (from: number, to: number, className: string) => {
    for (let number = doc.lineAt(from).number; number <= doc.lineAt(to).number; number += 1) {
      const current = doc.line(number);
      decorations.push(line(className).range(current.from));
    }
  };
  const marker = (from: number, to: number, editing: boolean, trailingSpace = true) => {
    if (editing) return add(from, to, syntax);
    add(from, trailingSpace ? spaced(to) : to, hidden);
  };

  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter: (ref) => {
        const node = ref.node;
        const name = node.name;
        const heading = /^(ATX|Setext)Heading(\d)$/.exec(name);
        if (heading) {
          const level = heading[2];
          if (heading[1] === "ATX") {
            const row = doc.lineAt(node.from);
            const gutterMark = gutterHeadingMark(state, row.from);
            decorations.push(line(gutterMark ? `md-h${level} md-atx` : `md-h${level}`).range(row.from));
            for (const child of node.getChildren("HeaderMark")) {
              if (child.from > node.from) {
                const from = doc.sliceString(child.from - 1, child.from) === " " ? child.from - 1 : child.from;
                marker(from, child.to, shows(from, child.to), false);
              } else if (gutterMark) {
                const to = spaced(child.to);
                if (shows(child.from, to)) {
                  add(child.from, to, Decoration.mark({ class: "md-heading-marker md-heading-active", attributes: { "data-marker-width": String(to - child.from) } }));
                } else {
                  add(child.from, to, hidden);
                  const current = !!active && active.first <= row.number && row.number <= active.last;
                  headings.push(new HeadingMarker(Number(level), current).range(row.from));
                }
              } else marker(child.from, child.to, shows(child.from, spaced(child.to)));
            }
          } else {
            const underline = node.getChild("HeaderMark");
            lines(node.from, underline ? underline.from - 1 : node.to, `md-h${level}`);
            if (underline) add(underline.from, underline.to, syntax);
          }
          return;
        }
        switch (name) {
          case "Emphasis":
          case "StrongEmphasis":
          case "Strikethrough": {
            add(node.from, node.to, mark(INLINE_STYLES[name]));
            const editing = shows(node.from, node.to);
            for (let child = node.firstChild; child; child = child.nextSibling) {
              if (INLINE_MARKS.has(child.name)) marker(child.from, child.to, editing, false);
            }
            return;
          }
          case "InlineCode": {
            const marks = node.getChildren("CodeMark");
            const editing = shows(node.from, node.to);
            const first = marks[0];
            const last = marks.at(-1);
            if (first && last && last.from > first.to) add(first.to, last.from, mark("md-code"));
            for (const child of marks) marker(child.from, child.to, editing, false);
            return false;
          }
          case "Link": {
            const marks = node.getChildren("LinkMark");
            const editing = shows(node.from, node.to);
            const url = node.getChild("URL");
            const text = marks.length >= 2 ? [marks[0].to, marks[1].from] : undefined;
            if (text) add(text[0], text[1], Decoration.mark({ class: editing ? "md-link md-link-editing" : "md-link", attributes: url ? { title: doc.sliceString(url.from, url.to) } : {} }));
            if (editing || marks.length < 2) {
              for (const child of marks) add(child.from, child.to, syntax);
              if (url) add(url.from, url.to, syntax);
            } else {
              add(marks[0].from, marks[0].to, hidden);
              add(marks[1].from, node.to, hidden);
            }
            return;
          }
          case "Image": {
            if (doc.lineAt(node.from).number !== doc.lineAt(node.to).number) {
              add(node.from, node.to, syntax);
              return false;
            }
            const marks = node.getChildren("LinkMark");
            const alt = marks.length >= 2 ? doc.sliceString(marks[0].to, marks[1].from) : "";
            const destination = linkTarget(state, node);
            if (shows(node.from, node.to)) {
              add(node.from, node.to, syntax);
              if (isLocalImage(destination)) decorations.push(Decoration.widget({ widget: mediaWidget(destination, alt, true, media), side: 1 }).range(node.to));
            } else {
              add(node.from, node.to, Decoration.replace({ widget: mediaWidget(destination, alt, false, media) }));
            }
            return false;
          }
          case "Autolink": {
            const editing = shows(node.from, node.to);
            const url = node.getChild("URL");
            const destination = url ? doc.sliceString(url.from, url.to) : undefined;
            const label = !editing && destination ? documentLinkWidget(state, destination) : undefined;
            if (label) {
              add(node.from, node.to, Decoration.replace({ widget: label }));
              return false;
            }
            add(node.from, node.to, Decoration.mark({ class: editing ? "md-link md-link-editing" : "md-link", attributes: followable && destination ? { title: destination } : {} }));
            for (const child of node.getChildren("LinkMark")) marker(child.from, child.to, editing, false);
            return false;
          }
          case "URL": {
            if (node.parent?.name === "Link" || node.parent?.name === "Image" || node.parent?.name === "LinkReference") return;
            const editing = shows(node.from, node.to);
            const destination = doc.sliceString(node.from, node.to);
            const label = editing ? undefined : documentLinkWidget(state, destination);
            if (label) add(node.from, node.to, Decoration.replace({ widget: label }));
            else add(node.from, node.to, Decoration.mark({ class: editing ? "md-link md-link-editing" : "md-link", attributes: followable ? { title: destination } : {} }));
            return;
          }
          case "Blockquote":
            lines(node.from, node.to, "md-quote");
            return;
          case "QuoteMark":
            marker(node.from, node.to, shows(node.from, spaced(node.to)));
            return;
          case "ListMark": {
            const row = doc.lineAt(node.from);
            const ordered = node.parent?.parent?.name === "OrderedList";
            const task = taskMarker(node);
            let indent = spaced(node.to) - row.from;
            if (task && !shows(node.from, task.to)) {
              const from = ordered ? task.from : node.from;
              if (ordered) add(node.from, node.to, syntax);
              const checked = doc.sliceString(task.from + 1, task.from + 2) !== " ";
              add(from, task.to, Decoration.replace({ widget: new TaskCheckbox(checked, taskLabel(state, task), state.readOnly) }));
              indent = from - row.from + 3;
            } else if (task) {
              add(node.from, node.to, syntax);
              add(task.from, task.to, syntax);
              indent = spaced(task.to) - row.from;
            } else {
              const bare = spaced(node.to) === node.to && shows(node.from, node.to);
              if (ordered || bare) add(node.from, node.to, syntax);
              else add(node.from, node.to, bullet);
            }
            decorations.push(line("md-list", { "data-list-indent": String(indent) }).range(row.from));
            return;
          }
          case "HorizontalRule":
            if (shows(node.from, node.to)) add(node.from, node.to, syntax);
            else {
              decorations.push(line("md-hr").range(doc.lineAt(node.from).from));
              add(node.from, node.to, hidden);
            }
            return false;
          case "FencedCode": {
            const editing = shows(node.from, node.to);
            const first = doc.lineAt(node.from);
            const last = doc.lineAt(node.to);
            const mark = node.lastChild;
            const closed = mark?.name === "CodeMark" && doc.lineAt(mark.from).number > first.number;
            for (let number = first.number; number <= last.number; number += 1) {
              const current = doc.line(number);
              const fence = number === first.number || (closed && number === last.number);
              const classes = ["md-codeblock"];
              if (number === first.number) classes.push("md-codeblock-start");
              if (number === last.number) classes.push("md-codeblock-end");
              if (fence) {
                if (editing) add(current.from, current.to, syntax);
                else {
                  classes.push("md-fence");
                  add(current.from, current.to, hidden);
                }
              }
              decorations.push(line(classes.join(" ")).range(current.from));
            }
            return false;
          }
          case "CodeBlock": {
            const first = doc.lineAt(node.from).number;
            const last = doc.lineAt(node.to).number;
            for (let number = first; number <= last; number += 1) {
              const classes = ["md-codeblock"];
              if (number === first) classes.push("md-codeblock-start");
              if (number === last) classes.push("md-codeblock-end");
              decorations.push(line(classes.join(" ")).range(doc.line(number).from));
            }
            return false;
          }
          case "Table":
            lines(node.from, node.to, "md-table");
            return;
          case "TableHeader":
            add(node.from, node.to, mark("md-table-header"));
            return;
          case "TableDelimiter":
            add(node.from, node.to, syntax);
            return;
          case "Escape":
            if (mdx && node.to - node.from === 2) marker(node.from, node.from + 1, shows(node.from, node.to), false);
            return false;
          case MDX_JSX:
          case MDX_ESM:
            lines(node.from, node.to, "md-mdx-source");
            return false;
          case "LinkReference":
          case "HTMLBlock":
          case "CommentBlock":
          case "HTMLTag":
          case "Comment":
            add(node.from, node.to, syntax);
            return false;
        }
      },
    });
  }

  return { decorations: Decoration.set(decorations, true), headings: RangeSet.of(headings, true) };
}

const livePreview = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    headings: RangeSet<GutterMarker>;
    constructor(view: EditorView) {
      ({ decorations: this.decorations, headings: this.headings } = buildDecorations(view));
    }
    update(update: ViewUpdate) {
      if (
        update.docChanged ||
        update.viewportChanged ||
        update.startState.field(reveal) !== update.state.field(reveal) ||
        update.startState.facet(linkSupport) !== update.state.facet(linkSupport) ||
        syntaxTree(update.startState) !== syntaxTree(update.state)
      ) {
        ({ decorations: this.decorations, headings: this.headings } = buildDecorations(update.view));
      }
    }
  },
  {
    decorations: (plugin) => plugin.decorations,
    eventHandlers: {
      mousedown(event, view) {
        if (event.button !== 0) return false;
        const end = () => {
          window.removeEventListener("mouseup", end);
          window.removeEventListener("dragend", end);
          if (view.state.field(reveal).pointer) view.dispatch({ effects: setPointer.of(false) });
        };
        window.addEventListener("mouseup", end);
        window.addEventListener("dragend", end);
        return false;
      },
      compositionend(_event, view) {
        setTimeout(() => {
          if (!view.compositionStarted && view.state.field(reveal).composing) view.dispatch({ effects: setComposing.of(false) });
        }, 60);
        return false;
      },
    },
  },
);

const headingGutter = gutter({
  class: "md-heading-gutter",
  markers: (view) => view.plugin(livePreview)?.headings ?? RangeSet.empty,
  domEventHandlers: {
    mousedown(view, block, event) {
      const mark = (event as MouseEvent).button === 0 ? gutterHeadingMark(view.state, block.from) : null;
      if (!mark) return false;
      view.focus();
      view.dispatch({ selection: { anchor: mark.from, head: mark.to }, userEvent: "select" });
      return true;
    },
  },
});

export type LineEndings = "lf" | "crlf" | "mixed";

export const lineEndings = Facet.define<LineEndings, LineEndings>({ combine: (values) => values[0] ?? "lf" });
const lineEndingConfig = new Compartment();

function lineEndingsOf(file: string): LineEndings {
  const windows = file.includes("\r\n");
  if (/\r(?!\n)/.test(file) || (windows && /(^|[^\r])\n/.test(file))) return "mixed";
  return windows ? "crlf" : "lf";
}

function lineEndingExtension(mode: LineEndings): Extension {
  return [lineEndings.of(mode), mode === "mixed" ? EditorState.lineSeparator.of("\n") : []];
}

export function fileText(state: EditorState): string {
  const text = state.sliceDoc();
  return state.facet(lineEndings) === "crlf" ? text.replace(/\n/g, "\r\n") : text;
}

export function replaceDocument(state: EditorState, file: string): TransactionSpec {
  const mode = lineEndingsOf(file);
  const switching = mode !== state.facet(lineEndings);
  const target = switching ? EditorState.create({ doc: file, extensions: lineEndingExtension(mode) }).doc : state.toText(file);
  const current = state.sliceDoc();
  const next = target.sliceString(0);
  return {
    changes: documentChanges(current, next).map(change => ({ ...change, insert: Text.of(change.insert.split("\n")) })),
    effects: switching ? lineEndingConfig.reconfigure(lineEndingExtension(mode)) : [],
    annotations: [Transaction.userEvent.of("external"), Transaction.addToHistory.of(false), isolateHistory.of("full")],
  };
}

export function runEditCommand(command: EditCommand): void {
  const focused = document.activeElement?.closest<HTMLElement>(".cm-editor");
  if (command === "find" || command === "find-next" || command === "find-previous") {
    runFindCommand(command);
    return;
  }
  if (command === "insert-image") {
    const editor = focused ?? document.querySelector<HTMLElement>(".editor .cm-editor");
    const view = editor ? EditorView.findFromDOM(editor) : null;
    if (view) insertImage(view);
    return;
  }
  const active = document.activeElement as HTMLElement | null;
  const editable = active?.isContentEditable || active?.closest("input, textarea, select, [role=textbox]");
  const fallback = !editable && !document.querySelector("dialog[open], [aria-modal=true]")
    ? document.querySelector<HTMLElement>(".editor .cm-editor") : null;
  const target = focused ?? fallback;
  const available = target && !target.closest("[inert], [hidden]") && target.getClientRects().length > 0;
  const view = available ? EditorView.findFromDOM(target) : null;
  if (command === "select-all") {
    const cell = editingTableCell();
    if (cell) selectTableCell(cell);
    else if (view && !(editable && !active?.closest(".cm-content"))) {
      view.focus();
      selectAll(view);
    } else document.execCommand("selectAll");
    return;
  }
  if (runTableCellHistory(command)) return;
  if (view) {
    view.focus();
    (command === "undo" ? undo : redo)(view);
  } else if (!focused && editable) document.execCommand(command);
}

function indentationOf(state: EditorState, line: Line, first: Line): { from: number; to: number } {
  const tree = ensureSyntaxTree(state, line.to, 50) ?? syntaxTree(state);
  const white = (from: number) => from + /^[ \t]*/.exec(state.sliceDoc(from, line.to))![0].length;
  let from = line.from;
  for (;;) {
    const mark = tree.resolveInner(white(from), 1);
    let quote = mark.parent;
    while (quote && quote.name !== "Blockquote") quote = quote.parent;
    if (mark.name !== "QuoteMark" || mark.from !== white(from) || !quote || quote.from > first.to) break;
    from = mark.to + (/[ \t]/.test(state.sliceDoc(mark.to, mark.to + 1)) ? 1 : 0);
  }
  return { from, to: white(from) };
}

function listMarkOn(state: EditorState, line: Line): SyntaxNode | null {
  const at = indentationOf(state, line, line).to;
  const mark = (ensureSyntaxTree(state, line.to, 50) ?? syntaxTree(state)).resolveInner(at, 1);
  return mark.name === "ListMark" && mark.from === at ? mark : null;
}

const columnOf = (state: EditorState, position: number) => {
  const line = state.doc.lineAt(position);
  return countColumn(line.text.slice(0, position - line.from), state.tabSize);
};

function textColumn(state: EditorState, mark: SyntaxNode): number {
  const line = state.doc.lineAt(mark.from);
  const end = mark.to - line.from;
  const space = /^[ \t]*/.exec(line.text.slice(end))![0];
  const markEnd = columnOf(state, mark.to);
  const text = countColumn(line.text.slice(0, end + space.length), state.tabSize);
  return space && text - markEnd <= 4 && end + space.length < line.text.length ? text : markEnd + 1;
}

function previousBlock(node: SyntaxNode | null | undefined): SyntaxNode | null {
  let previous = node?.prevSibling ?? null;
  while (previous?.name === "QuoteMark") previous = previous.prevSibling;
  return previous;
}

function orderedItemAt(state: EditorState, position: number): SyntaxNode | null {
  const item = listMarkOn(state, state.doc.lineAt(position))?.parent;
  return item?.parent?.name === "OrderedList" ? item : null;
}

function renumberShiftedLists(before: EditorState, shifted: Transaction, movedLines: number[]): ChangeSpec[] {
  const after = shifted.state;
  ensureSyntaxTree(after, after.doc.length, 100);
  const backwards = shifted.changes.invert(before.doc);
  const lists = new Map<number, SyntaxNode>();
  const addListAt = (position: number) => {
    const list = orderedItemAt(after, position)?.parent;
    if (list) lists.set(list.from, list);
  };
  for (const number of movedLines) {
    const line = after.doc.line(number);
    addListAt(line.from);
    const left = orderedItemAt(before, before.doc.line(number).from);
    let next = left?.nextSibling;
    while (next?.name === "QuoteMark") next = next.nextSibling;
    if (next?.name === "ListItem") addListAt(shifted.changes.mapPos(next.from, 1));
  }
  const changes: ChangeSpec[] = [];
  for (const list of lists.values()) {
    let number: number | undefined;
    for (let item = list.firstChild; item; item = item.nextSibling) {
      const mark = item.name === "ListItem" ? item.firstChild : null;
      if (mark?.name !== "ListMark") continue;
      const [, digits = "", delimiter = "."] = /^(\d+)([.)])$/.exec(after.sliceDoc(mark.from, mark.to)) ?? [];
      if (!digits) continue;
      if (number !== undefined) number += 1;
      else {
        const formerly = orderedItemAt(before, backwards.mapPos(item.from, 1));
        number = formerly && previousBlock(formerly)?.name === "ListItem" ? 1 : Number(digits);
      }
      const insert = `${number}${delimiter}`;
      if (insert !== after.sliceDoc(mark.from, mark.to)) changes.push({ from: mark.from, to: mark.to, insert });
    }
  }
  return changes;
}

function shiftLines(direction: 1 | -1): StateCommand {
  return ({ state, dispatch }) => {
    if (state.readOnly) return false;
    let atLine = -1;
    const movedLines: number[] = [];
    const shift = state.changeByRange((range) => {
      const first = state.doc.lineAt(range.from);
      const mark = listMarkOn(state, first);
      const item = mark?.parent;
      const list = item?.parent;
      const above = previousBlock(list);
      const previous = previousBlock(item) ?? (above?.name === "BulletList" || above?.name === "OrderedList" ? above.lastChild : null);
      const relative = direction > 0 ? previous : list?.parent;
      const target = relative?.name === "ListItem" && relative.firstChild?.name === "ListMark" ? relative.firstChild : null;
      const by = mark && target ? (direction > 0 ? textColumn(state, target) : columnOf(state, target.from)) - columnOf(state, mark.from) : direction * getIndentUnit(state);
      const changes: ChangeSpec[] = [];
      for (let position = range.from; position <= range.to; ) {
        const line = state.doc.lineAt(position);
        if (line.number > atLine && (range.empty || range.to > line.from)) {
          atLine = line.number;
          movedLines.push(line.number);
          const { from, to } = indentationOf(state, line, first);
          const space = state.sliceDoc(from, to);
          const insert = indentString(state, Math.max(0, columnOf(state, to) - columnOf(state, from) + by));
          let keep = 0;
          while (keep < space.length && keep < insert.length && space.charCodeAt(keep) === insert.charCodeAt(keep)) keep += 1;
          if (keep < space.length || keep < insert.length) changes.push({ from: from + keep, to, insert: insert.slice(keep) });
        }
        position = line.to + 1;
      }
      const set = state.changes(changes);
      return { changes, range: EditorSelection.range(set.mapPos(range.anchor, 1), set.mapPos(range.head, 1)) };
    });
    const userEvent = direction > 0 ? "input.indent" : "delete.dedent";
    const shifted = state.update(shift, { userEvent });
    const renumber = shifted.state.changes(renumberShiftedLists(state, shifted, movedLines));
    if (renumber.empty) dispatch(shifted);
    else dispatch(state.update({ changes: shifted.changes.compose(renumber), selection: shifted.newSelection.map(renumber, 1), userEvent }));
    return true;
  };
}

const GUIDANCE = "Start with your idea. Nuanced will help you work through the details.";
const emptyDocumentConfig = new Compartment();

function emptyDocument(guided: boolean): Extension {
  if (!guided) return placeholder("Start writing…");
  const guidance = document.createElement("span");
  guidance.className = "writing-guidance";
  guidance.textContent = GUIDANCE;
  return [placeholder(guidance), EditorView.contentAttributes.of({ "aria-placeholder": GUIDANCE })];
}

export function setWritingGuidance(guided: boolean): StateEffect<unknown> {
  return emptyDocumentConfig.reconfigure(emptyDocument(guided));
}

function exitFencedCode(view: EditorView): boolean {
  const { state } = view;
  const { main } = state.selection;
  if (state.selection.ranges.length > 1 || !main.empty) return false;
  const doc = state.doc;
  const line = doc.lineAt(main.head);
  let block: SyntaxNode | null = syntaxTree(state).resolveInner(main.head, -1);
  while (block && block.name !== "FencedCode") block = block.parent;
  if (!block) return false;
  const opener = block.firstChild;
  if (opener?.name !== "CodeMark") return false;
  const openerLine = doc.lineAt(opener.from);
  const prefix = doc.sliceString(openerLine.from, opener.from);
  const quotes = prefix.replace(/[^>]/g, "");
  if (/[^\s>]/.test(line.text) || line.text.replace(/[^>]/g, "") !== quotes) return false;
  const last = block.lastChild;
  const closer = last?.name === "CodeMark" && doc.lineAt(last.from).number > openerLine.number ? last : null;
  if (closer) {
    const closerLine = doc.lineAt(closer.from);
    if (line.number + 1 !== closerLine.number) return false;
    view.dispatch({
      changes: [
        { from: line.from, to: closerLine.from },
        { from: closerLine.to, insert: state.lineBreak },
      ],
      selection: { anchor: line.from + closerLine.to - closerLine.from + state.lineBreak.length },
      userEvent: "input",
      scrollIntoView: true,
    });
  } else {
    const indent = prefix.replace(/[-*+]|\d{1,9}[.)]/g, (marker) => " ".repeat(marker.length));
    const insert = indent + doc.sliceString(opener.from, opener.to) + state.lineBreak;
    view.dispatch({
      changes: { from: line.from, to: line.to, insert },
      selection: { anchor: line.from + insert.length },
      userEvent: "input",
      scrollIntoView: true,
    });
  }
  return true;
}

export function markdownEditorState(doc: string, extensions: Extension[] = [], { guided = false, snapshot, format = "markdown" }: { guided?: boolean; snapshot?: DocumentHistory; format?: DocumentFormat } = {}): EditorState {
  return EditorState.create({
    doc,
    selection: snapshot?.selection,
    extensions: [
      lineEndingConfig.of(lineEndingExtension(snapshot?.lineEndings ?? lineEndingsOf(doc))),
      history(),
      protectExternalHistory,
      snapshot ? [historyField.init(() => snapshot.history), externalHistory.init(() => snapshot.external)] : [],
      keymap.of([
        {
          key: "Escape",
          run: (view) => {
            view.contentDOM.blur();
            return true;
          },
        },
        { key: "Tab", run: shiftLines(1), shift: shiftLines(-1) },
        { key: "Mod-]", run: shiftLines(1) },
        { key: "Mod-[", run: shiftLines(-1) },
        ...historyKeymap,
        ...defaultKeymap,
      ]),
      formatConfig.of(formatExtension(format)),
      Prec.high(
        keymap.of([
          { key: "Enter", run: exitFencedCode },
          { key: "Enter", run: continueListMarkup },
          { key: "Mod-Enter", run: toggleSelectedTasks },
          { key: "Backspace", run: deleteMarkupBackward },
        ]),
      ),
      reveal,
      documentFind,
      EditorView.focusChangeEffect.of((_state, focusing) => setFocused.of(focusing)),
      EditorView.updateListener.of((update) => {
        const focused = update.view.hasFocus;
        if (update.state.field(reveal).focused !== focused) update.view.dispatch({ effects: setFocused.of(focused) });
      }),
      renderedTables,
      livePreview,
      headingGutter,
      links,
      openLinks,
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({ "aria-label": "Document", spellcheck: "true" }),
      emptyDocumentConfig.of(emptyDocument(guided)),
      ...extensions,
    ],
  });
}
