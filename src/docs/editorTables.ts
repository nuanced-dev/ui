import { syntaxTree } from "@codemirror/language";
import { type EditorState, StateField, type Range } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, type DecorationSet } from "@codemirror/view";
import { linkSupport } from "./editorLinks.js";
import { mountTable, refreshTable } from "./editorTableCells.js";
import { reveal } from "./editorReveal.js";

class TableWidget extends WidgetType {
  constructor(readonly source: string, readonly linkOrigin: string | undefined) {
    super();
  }
  eq(other: TableWidget) {
    return other.source === this.source && other.linkOrigin === this.linkOrigin;
  }
  toDOM(view: EditorView) {
    const container = document.createElement("div");
    container.className = "md-table-widget";
    mountTable(container, this.source, view);
    return container;
  }
  updateDOM(dom: HTMLElement, view: EditorView) {
    return refreshTable(dom, this.source, view);
  }
}

function tableDecorations(state: EditorState): DecorationSet {
  const { doc } = state;
  const { points } = state.field(reveal);
  const linkOrigin = state.facet(linkSupport)?.origin;
  const tables: Range<Decoration>[] = [];
  for (let node = syntaxTree(state).topNode.firstChild; node; node = node.nextSibling) {
    if (node.name !== "Table") continue;
    const first = doc.lineAt(node.from);
    const last = doc.lineAt(node.to);
    if (node.from !== first.from || doc.sliceString(node.to, last.to).trim()) continue;
    if (points.some((point) => first.from <= point && point <= last.to)) continue;
    tables.push(Decoration.replace({ widget: new TableWidget(doc.sliceString(node.from, node.to), linkOrigin), block: true }).range(first.from, last.to));
  }
  return Decoration.set(tables);
}

export const renderedTables = StateField.define<DecorationSet>({
  create: tableDecorations,
  update(value, tr) {
    if (tr.docChanged || tr.startState.field(reveal) !== tr.state.field(reveal) || syntaxTree(tr.startState) !== syntaxTree(tr.state) || tr.startState.facet(linkSupport) !== tr.state.facet(linkSupport)) return tableDecorations(tr.state);
    return value;
  },
  provide: (field) => EditorView.decorations.from(field),
});
