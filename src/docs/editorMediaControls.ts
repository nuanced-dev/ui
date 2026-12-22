import { isolateHistory } from "@codemirror/commands";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { Facet, type EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import type { MediaKind } from "../shared/mediaControls.js";

export interface ExpandedImage {
  url: string;
  name: string;
  alt: string;
}

export interface MediaControls {
  expand(image: ExpandedImage): void;
}

export const mediaControls = Facet.define<MediaControls, MediaControls | undefined>({ combine: (values) => values[0] });

export function canRemoveMedia(state: EditorState): boolean {
  return !state.readOnly && Boolean(state.facet(mediaControls));
}

interface Span {
  from: number;
  to: number;
}

function imageAt(state: EditorState, position: number, trailing: boolean): Span | undefined {
  const tree = ensureSyntaxTree(state, Math.min(state.doc.length, position + 1), 50) ?? syntaxTree(state);
  for (const side of trailing ? [-1, 1] as const : [1, -1] as const) {
    for (let node: SyntaxNode | null = tree.resolveInner(position, side); node; node = node.parent) {
      if (node.name === "Image") return { from: node.from, to: node.to };
    }
  }
  return undefined;
}

function withSurroundingSpace(state: EditorState, { from, to }: Span): Span {
  const { doc } = state;
  const first = doc.lineAt(from);
  const last = doc.lineAt(to);
  const blank = (number: number) => !doc.line(number).text.trim();
  if (doc.sliceString(first.from, from).trim() || doc.sliceString(to, last.to).trim()) {
    const spaceBefore = from > first.from && doc.sliceString(from - 1, from) === " ";
    const spaceAfter = to < last.to && doc.sliceString(to, to + 1) === " ";
    if (spaceBefore && (spaceAfter || to === last.to)) return { from: from - 1, to };
    if (spaceAfter && from === first.from) return { from, to: to + 1 };
    return { from, to };
  }
  const hasPrevious = first.number > 1;
  const hasNext = last.number < doc.lines;
  if (!hasNext) {
    if (!hasPrevious) return { from: first.from, to: last.to };
    const previous = doc.line(first.number - 1);
    if (previous.text.trim() || previous.number === 1) return { from: previous.to, to: last.to };
    return { from: doc.line(previous.number - 1).to, to: last.to };
  }
  const next = doc.line(last.number + 1);
  const spacedBefore = !hasPrevious || blank(first.number - 1);
  if (!spacedBefore || next.text.trim()) return { from: first.from, to: next.from };
  if (next.number < doc.lines) return { from: first.from, to: doc.line(next.number + 1).from };
  return { from: hasPrevious ? doc.line(first.number - 1).from : first.from, to: next.from };
}

function besideMedia(state: EditorState, found: Span, removed: Span): number {
  const inMedia = (position: number) => Boolean(imageAt(state, position, false) ?? imageAt(state, position, true));
  const candidates = [removed.from - 1, found.from - 1, found.to + 1, removed.to + 1];
  return candidates.find((position) => position >= 0 && position <= state.doc.length && !inMedia(position)) ?? found.from;
}

function occurrence(view: EditorView, widget: HTMLElement, trailing: boolean): Span | undefined {
  const position = view.posAtDOM(widget);
  return imageAt(view.state, position, trailing);
}

let lastPointer = "mouse";

function closeIcon(): SVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const path = svg.appendChild(document.createElementNS("http://www.w3.org/2000/svg", "path"));
  path.setAttribute("d", "m6 6 12 12M6 18 18 6");
  return svg;
}

export function removeButton(view: EditorView, widget: HTMLElement, kind: MediaKind, name: string, trailing = false): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "md-media-remove";
  button.setAttribute("aria-label", name ? `Remove ${kind}: ${name}` : `Remove ${kind}`);
  button.title = `Remove ${kind}`;
  button.append(closeIcon());
  button.addEventListener("pointerdown", (event) => {
    lastPointer = event.pointerType || "mouse";
  });
  button.addEventListener("mousedown", (event) => {
    event.preventDefault();
    event.stopPropagation();
  });
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (!canRemoveMedia(view.state)) return;
    const found = occurrence(view, widget, trailing);
    if (!found) return;
    const removed = withSurroundingSpace(view.state, found);
    view.dispatch({ selection: { anchor: besideMedia(view.state, found, removed) } });
    view.dispatch({ changes: removed, userEvent: "delete.media", annotations: isolateHistory.of("full") });
    if (event.detail === 0 || lastPointer !== "touch") view.focus();
  });
  return button;
}

export function expandButton(view: EditorView, image: HTMLImageElement, name: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "md-image-expand";
  button.setAttribute("aria-label", `Expand image: ${name}`);
  button.setAttribute("aria-haspopup", "dialog");
  button.append(image);
  button.addEventListener("mousedown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
  });
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    const controls = view.state.facet(mediaControls);
    if (!controls) return;
    controls.expand({ url: image.currentSrc || image.src, name, alt: image.alt || name });
  });
  return button;
}

export function isMediaControl(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest(".md-media-remove, .md-image-expand"));
}
