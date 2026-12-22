import { insertNewlineContinueMarkupCommand } from "@codemirror/lang-markdown";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorSelection, type EditorState, type StateCommand, type Transaction } from "@codemirror/state";
import { type EditorView, WidgetType } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";

export function taskMarker(listMark: SyntaxNode): SyntaxNode | null {
  const task = listMark.nextSibling;
  return task?.name === "Task" && task.firstChild?.name === "TaskMarker" ? task.firstChild : null;
}

const TASK_MARKUP = new Set(["EmphasisMark", "StrikethroughMark", "CodeMark", "LinkMark", "URL", "LinkLabel", "LinkTitle"]);

export function taskLabel(state: EditorState, marker: SyntaxNode): string {
  const from = marker.to;
  const to = state.doc.lineAt(marker.to).to;
  let text = "";
  let at = from;
  syntaxTree(state).iterate({
    from,
    to,
    enter: (ref) => {
      const hidden = ref.name === "URL" ? ["Link", "Image"].includes(ref.node.parent?.name ?? "") : TASK_MARKUP.has(ref.name);
      if (!hidden || ref.to <= at) return;
      text += state.doc.sliceString(at, Math.max(at, ref.from));
      at = Math.min(ref.to, to);
      return false;
    },
  });
  return (text + state.doc.sliceString(at, to)).trim();
}

const isChecked = (state: EditorState, marker: SyntaxNode) => state.doc.sliceString(marker.from + 1, marker.from + 2) !== " ";

function setTasks(state: EditorState, markers: SyntaxNode[], checked: boolean): Transaction {
  const changes = markers
    .filter((marker) => isChecked(state, marker) !== checked)
    .map((marker) => ({ from: marker.from + 1, to: marker.from + 2, insert: checked ? "x" : " " }));
  return state.update({ changes, userEvent: "input.toggle" });
}

function toggleTask(view: EditorView, position: number): boolean {
  if (view.state.readOnly) return false;
  const node = syntaxTree(view.state).resolveInner(position, 1);
  const marker = node.name === "ListMark" ? taskMarker(node) : node.name === "TaskMarker" ? node : null;
  if (!marker) return false;
  view.dispatch(setTasks(view.state, [marker], !isChecked(view.state, marker)));
  return true;
}

export class TaskCheckbox extends WidgetType {
  constructor(readonly checked: boolean, readonly label: string, readonly readOnly: boolean) {
    super();
  }
  eq(other: TaskCheckbox) {
    return other.checked === this.checked && other.label === this.label && other.readOnly === this.readOnly;
  }
  toDOM(view: EditorView) {
    const span = document.createElement("span");
    span.className = "md-task";
    const box = span.appendChild(document.createElement("input"));
    box.type = "checkbox";
    box.addEventListener("mousedown", (event) => event.preventDefault());
    box.addEventListener("click", (event) => {
      if (!toggleTask(view, view.posAtDOM(span))) event.preventDefault();
    });
    this.updateDOM(span);
    return span;
  }
  updateDOM(dom: HTMLElement) {
    const box = dom.querySelector("input");
    if (!box) return false;
    box.checked = this.checked;
    box.disabled = this.readOnly;
    if (this.label) box.setAttribute("aria-label", this.label);
    else box.removeAttribute("aria-label");
    return true;
  }
}

function selectedTaskMarkers(state: EditorState): SyntaxNode[] {
  const markers = new Map<number, SyntaxNode>();
  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from);
    const endsAtLineStart = !range.empty && range.to === state.doc.lineAt(range.to).from;
    const last = state.doc.lineAt(endsAtLineStart ? range.to - 1 : range.to);
    const tree = ensureSyntaxTree(state, last.to, 50) ?? syntaxTree(state);
    tree.iterate({
      from: first.from,
      to: last.to,
      enter: (ref) => {
        if (ref.name === "TaskMarker") markers.set(ref.from, ref.node);
      },
    });
  }
  return [...markers.values()];
}

export const toggleSelectedTasks: StateCommand = ({ state, dispatch }) => {
  if (state.readOnly) return false;
  const markers = selectedTaskMarkers(state);
  if (!markers.length) return false;
  dispatch(setTasks(state, markers, markers.some((marker) => !isChecked(state, marker))));
  return true;
};

const continueMarkup = insertNewlineContinueMarkupCommand({ nonTightLists: false });

function orderedTaskAtCaret(state: EditorState): SyntaxNode | null {
  const { main } = state.selection;
  if (state.selection.ranges.length > 1 || !main.empty) return null;
  const line = state.doc.lineAt(main.head);
  const tree = ensureSyntaxTree(state, line.to, 50) ?? syntaxTree(state);
  let marker: SyntaxNode | null = null;
  tree.iterate({
    from: line.from,
    to: line.to,
    enter: (ref) => {
      if (ref.name === "TaskMarker" && ref.node.parent?.parent?.parent?.name === "OrderedList") marker = ref.node;
    },
  });
  const found = marker as SyntaxNode | null;
  return found && main.head >= found.to ? found : null;
}

function captured(command: StateCommand, state: EditorState): Transaction | null {
  let result: Transaction | null = null;
  return command({ state, dispatch: (transaction) => (result = transaction) }) ? result : null;
}

export const continueListMarkup: StateCommand = ({ state, dispatch }) => {
  const marker = orderedTaskAtCaret(state);
  if (!marker) return continueMarkup({ state, dispatch });
  const line = state.doc.lineAt(marker.from);
  if (!/\S/.test(state.sliceDoc(marker.to, line.to))) {
    const stripped = state.update({ changes: { from: marker.from, to: line.to } });
    const next = captured(continueMarkup, stripped.state);
    if (!next) return false;
    dispatch(state.update({ changes: stripped.changes.compose(next.changes), selection: next.newSelection, userEvent: "input", scrollIntoView: true }));
    return true;
  }
  const next = captured(continueMarkup, state);
  if (!next) return false;
  const head = next.newSelection.main.head;
  const typed = next.state.sliceDoc(next.state.doc.lineAt(head).from, head);
  if (!/^[\s>]*\d+[.)] $/.test(typed)) {
    dispatch(next);
    return true;
  }
  const task = next.state.changes({ from: head, insert: "[ ] " });
  dispatch(state.update({ changes: next.changes.compose(task), selection: EditorSelection.cursor(task.mapPos(head, 1)), userEvent: "input", scrollIntoView: true }));
  return true;
};
