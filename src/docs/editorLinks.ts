import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { Compartment, type EditorState, type Extension, type StateEffect } from "@codemirror/state";
import { EditorView, WidgetType } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { documentPathLabel, documentUrlPath, type LinkSurface } from "../shared/documentLinks.js";
import { documentMentions } from "./editorDocumentMentions.js";
import { linkEditing } from "./editorLinkCommand.js";
import { linkSupport, type LinkSupport } from "./editorLinkSupport.js";
import { reveal, setPointer } from "./editorReveal.js";
import { followsHeadingLink, headingFor, isFragmentLink, jumpToHeading } from "./headingAnchors.js";
import { isWebUrl } from "./Markdown.js";

export { linkSupport, type LinkSupport };

function followableLinks(support: LinkSupport | undefined): Extension {
  return support ? [linkSupport.of(support), EditorView.editorAttributes.of({ class: "md-links-open" }), linkEditing, support.mentionables ? documentMentions : []] : [];
}

const linksConfig = new Compartment();

export const links: Extension = linksConfig.of(followableLinks(undefined));

export function setLinkSupport(support: LinkSupport | undefined): StateEffect<unknown> {
  return linksConfig.reconfigure(followableLinks(support));
}

class DocumentLinkLabel extends WidgetType {
  constructor(readonly label: string, readonly url: string) {
    super();
  }
  eq(other: DocumentLinkLabel) {
    return other.label === this.label && other.url === this.url;
  }
  toDOM() {
    const span = document.createElement("span");
    span.className = "md-link md-doc-link";
    span.textContent = this.label;
    span.title = this.url;
    span.dataset.url = this.url;
    span.setAttribute("role", "link");
    return span;
  }
  ignoreEvent() {
    return false;
  }
}

export function documentLinkLabel(state: EditorState, url: string): string | undefined {
  const path = documentUrlPath(url, state.facet(linkSupport)?.origin);
  return path ? documentPathLabel(path) : undefined;
}

export function documentLinkWidget(state: EditorState, url: string): WidgetType | undefined {
  const label = documentLinkLabel(state, url);
  return label ? new DocumentLinkLabel(label, url) : undefined;
}

function referenceKey(label: string): string {
  return label.trim().replace(/\s+/g, " ").toLowerCase();
}

export function linkTarget(state: EditorState, link: SyntaxNode): string | undefined {
  const slice = (from: number, to: number) => state.doc.sliceString(from, to);
  const url = link.getChild("URL");
  if (url) return slice(url.from, url.to);
  const marks = link.getChildren("LinkMark");
  const label = link.getChild("LinkLabel");
  const name = label && label.to - label.from > 2 ? slice(label.from + 1, label.to - 1) : marks.length >= 2 ? slice(marks[0].to, marks[1].from) : undefined;
  if (name === undefined) return undefined;
  const key = referenceKey(name);
  let target: string | undefined;
  (ensureSyntaxTree(state, state.doc.length, 200) ?? syntaxTree(state)).iterate({
    enter: (ref) => {
      if (target !== undefined) return false;
      if (ref.name !== "LinkReference") return;
      const definition = ref.node.getChild("LinkLabel");
      const destination = ref.node.getChild("URL");
      if (definition && destination && referenceKey(slice(definition.from + 1, definition.to - 1)) === key) target = slice(destination.from, destination.to);
      return false;
    },
  });
  return target;
}

export interface EditorLink {
  from: number;
  to: number;
  url: string | undefined;
}

export function linkAt(state: EditorState, position: number, sides: readonly (1 | -1)[] = [1]): EditorLink | undefined {
  for (const side of sides) {
    for (let node: SyntaxNode | null = syntaxTree(state).resolveInner(position, side); node; node = node.parent) {
      if (node.name === "URL" && node.parent?.name !== "Link") {
        const holder = node.parent?.name === "Autolink" ? node.parent : node;
        return { from: holder.from, to: holder.to, url: state.doc.sliceString(node.from, node.to) };
      }
      if (node.name === "Link") return { from: node.from, to: node.to, url: linkTarget(state, node) };
      if (node.name === "Autolink") {
        const url = node.getChild("URL");
        return { from: node.from, to: node.to, url: url ? state.doc.sliceString(url.from, url.to) : undefined };
      }
    }
  }
  return undefined;
}

function pressedLink(view: EditorView, event: MouseEvent): EditorLink | undefined {
  if (event.button !== 0 || event.shiftKey || event.altKey) return undefined;
  const target = event.target instanceof Element ? event.target.closest<HTMLElement>(".md-link") : null;
  if (!target || !view.contentDOM.contains(target)) return undefined;
  const position = target.dataset.url ? view.posAtDOM(target) : view.posAtCoords({ x: event.clientX, y: event.clientY });
  return position === null ? undefined : linkAt(view.state, position, [1, -1]);
}

function beingEdited(state: EditorState, link: EditorLink): boolean {
  return state.field(reveal).points.some((point) => link.from <= point && point <= link.to);
}

function leadsSomewhere(state: EditorState, url: string | undefined): url is string {
  return isFragmentLink(url) ? Boolean(headingFor(state, url)) : isWebUrl(url);
}

function opensOnPress(view: EditorView, event: MouseEvent): EditorLink | undefined {
  const link = pressedLink(view, event);
  if (!link || !leadsSomewhere(view.state, link.url)) return undefined;
  return event.metaKey || event.ctrlKey || view.state.readOnly || !beingEdited(view.state, link) ? link : undefined;
}

export function followLink(view: EditorView, url: string | undefined, surface: LinkSurface = "document"): boolean {
  const support = view.state.facet(linkSupport);
  if (!support || !url) return false;
  if (isFragmentLink(url)) {
    if (!jumpToHeading(view, url)) return false;
    return true;
  }
  if (!isWebUrl(url)) return false;
  support.follow(url, surface);
  return true;
}

const CLICK_SLOP = 4;

function followOnRelease(view: EditorView, press: MouseEvent, link: EditorLink): void {
  const { doc, selection } = view.state;
  const focused = view.hasFocus;
  const disarm = () => {
    window.removeEventListener("mouseup", release);
    window.removeEventListener("dragend", disarm);
  };
  const release = (event: MouseEvent) => {
    disarm();
    if (event.button !== 0 || Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) > CLICK_SLOP) return;
    if (view.state.doc !== doc || !view.state.selection.main.empty) return;
    view.dispatch({ selection, effects: setPointer.of(false), userEvent: "select" });
    if (!focused) view.contentDOM.blur();
    followLink(view, link.url);
  };
  window.addEventListener("mouseup", release);
  window.addEventListener("dragend", disarm);
}

export const openLinks = EditorView.domEventHandlers({
  mousedown(event, view) {
    if (view.state.facet(linkSupport)) {
      const link = event.detail === 1 ? opensOnPress(view, event) : undefined;
      if (link) followOnRelease(view, event, link);
      return false;
    }
    if (!followsHeadingLink(event, view.state) || !(event.target instanceof Element && event.target.closest(".md-link"))) return false;
    const position = view.posAtCoords({ x: event.clientX, y: event.clientY });
    const url = position === null ? undefined : linkAt(view.state, position)?.url;
    if (!isFragmentLink(url) || !jumpToHeading(view, url)) return false;
    event.preventDefault();
    return true;
  },

});
