import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorSelection, type EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";

const HEADING = /^(ATXHeading[1-6]|SetextHeading[12])$/;
const DROPPED = new Set(["HeaderMark", "EmphasisMark", "CodeMark", "LinkMark", "LinkTitle", "LinkLabel", "StrikethroughMark", "HTMLTag", "Image", "Comment"]);
const NOT_WORD = /[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu;

const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

export type HeadingAnchor = { id: string; from: number; to: number };

export function isFragmentLink(href: string | undefined): href is string {
  return !!href && href.startsWith("#") && href.length > 1;
}

export function followsHeadingLink(event: MouseEvent, state: EditorState): boolean {
  if (event.button !== 0 || event.shiftKey || event.altKey) return false;
  return state.readOnly || (mac ? event.metaKey : event.ctrlKey);
}

function droppedRanges(node: SyntaxNode, ranges: { from: number; to: number }[]): void {
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.name === "URL") {
      if (node.name === "Link" || node.name === "Image") ranges.push(child);
    } else if (child.name === "Escape") ranges.push({ from: child.from, to: child.from + 1 });
    else if (DROPPED.has(child.name)) ranges.push(child);
    else droppedRanges(child, ranges);
  }
}

function headingText(state: EditorState, heading: SyntaxNode): string {
  const dropped: { from: number; to: number }[] = [];
  droppedRanges(heading, dropped);
  let text = "";
  let cursor = heading.from;
  for (const range of dropped.sort((a, b) => a.from - b.from)) {
    if (range.from > cursor) text += state.doc.sliceString(cursor, range.from);
    cursor = Math.max(cursor, range.to);
  }
  text += state.doc.sliceString(cursor, heading.to);
  return text.replace(/\s*\n\s*/g, " ").trim();
}

export function githubSlug(text: string): string {
  return text.toLowerCase().replace(NOT_WORD, "").replace(/ /g, "-");
}

export function headingAnchors(state: EditorState): HeadingAnchor[] {
  const anchors: HeadingAnchor[] = [];
  const used = new Map<string, number>();
  const tree = ensureSyntaxTree(state, state.doc.length, 200) ?? syntaxTree(state);
  tree.iterate({
    enter: (node) => {
      if (!HEADING.test(node.name)) return undefined;
      const base = githubSlug(headingText(state, node.node));
      let id = base;
      while (used.has(id)) {
        const count = (used.get(base) ?? 0) + 1;
        used.set(base, count);
        id = `${base}-${count}`;
      }
      used.set(id, 0);
      anchors.push({ id, from: node.from, to: node.to });
      return false;
    },
  });
  return anchors;
}

function fragmentOf(href: string): string {
  const raw = href.slice(1);
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export function headingFor(state: EditorState, href: string): HeadingAnchor | undefined {
  const fragment = fragmentOf(href).replace(/^user-content-/, "");
  const anchors = headingAnchors(state);
  return anchors.find((anchor) => anchor.id === fragment) ?? anchors.find((anchor) => anchor.id === fragment.toLowerCase());
}

export function jumpToHeading(view: EditorView, href: string): boolean {
  const heading = headingFor(view.state, href);
  if (!heading) return false;
  const scroll = EditorView.scrollIntoView(heading.from, { y: "start", yMargin: 24 });
  if (view.state.readOnly) view.dispatch({ effects: scroll });
  else {
    const line = view.state.doc.lineAt(heading.from);
    view.dispatch({ selection: EditorSelection.cursor(line.to), effects: scroll, userEvent: "select" });
  }
  return true;
}
