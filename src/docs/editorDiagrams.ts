import { syntaxTree } from "@codemirror/language";
import { type EditorState, type Extension, type Range, StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet } from "@codemirror/view";
import { reveal } from "./editorReveal.js";
import { cachedDiagram, diagramTheme, renderDiagram, type DiagramResult, type DiagramTheme } from "./diagramRendering.js";

const DIAGRAM_LANGUAGE = /^mermaid$/i;
const themeChanged = StateEffect.define<DiagramTheme>();

function show(container: HTMLElement, source: string, result: DiagramResult): void {
  container.replaceChildren();
  container.removeAttribute("aria-busy");
  if ("image" in result) {
    const image = container.appendChild(document.createElement("img"));
    image.className = "md-diagram-image";
    image.alt = "Diagram";
    image.src = result.image.url;
    if (result.image.width > 0) image.style.maxWidth = `min(100%, ${result.image.width}px)`;
    return;
  }
  const message = container.appendChild(document.createElement("p"));
  message.className = "md-diagram-error";
  message.textContent = `Couldn’t draw this diagram: ${result.error}`;
  const code = container.appendChild(document.createElement("pre"));
  code.className = "md-diagram-source";
  code.textContent = source;
}

class DiagramWidget extends WidgetType {
  constructor(readonly source: string, readonly theme: DiagramTheme) {
    super();
  }

  eq(other: DiagramWidget): boolean {
    return other.source === this.source && other.theme === this.theme;
  }

  toDOM(view: EditorView): HTMLElement {
    const container = document.createElement("div");
    container.className = "md-diagram-widget";
    container.setAttribute("role", "img");
    container.setAttribute("aria-label", "Diagram");
    const cached = cachedDiagram(this.source, this.theme);
    if (cached) show(container, this.source, cached);
    else {
      container.setAttribute("aria-busy", "true");
      container.textContent = "Drawing diagram…";
      void renderDiagram(this.source, this.theme).then((result) => {
        if (!container.isConnected && !container.parentNode) return;
        show(container, this.source, result);
        view.requestMeasure();
      });
    }
    container.addEventListener("mousedown", (event) => {
      if (event.button !== 0 || view.state.readOnly) return;
      event.preventDefault();
      view.focus();
      view.dispatch({ selection: { anchor: view.posAtDOM(container) }, userEvent: "select" });
    });
    return container;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

function fenceSource(state: EditorState, from: number, to: number): string | undefined {
  const text = state.doc.sliceString(from, to);
  const lines = text.split("\n");
  const opening = /^(\s*)(`{3,}|~{3,})\s*([^\s`]*)/.exec(lines[0] ?? "");
  if (!opening || !DIAGRAM_LANGUAGE.test(opening[3] ?? "")) return undefined;
  const closing = lines.length > 1 && lines.at(-1)!.trim().startsWith(opening[2]!) ? lines.length - 1 : lines.length;
  return lines.slice(1, closing).join("\n").trim() || undefined;
}

function diagramDecorations(state: EditorState, theme: DiagramTheme): DecorationSet {
  const { doc } = state;
  const { points } = state.field(reveal);
  const diagrams: Range<Decoration>[] = [];
  for (let node = syntaxTree(state).topNode.firstChild; node; node = node.nextSibling) {
    if (node.name !== "FencedCode") continue;
    const first = doc.lineAt(node.from);
    const last = doc.lineAt(node.to);
    if (!state.readOnly && points.some((point) => first.from <= point && point <= last.to)) continue;
    const source = fenceSource(state, first.from, last.to);
    if (!source) continue;
    diagrams.push(Decoration.replace({ widget: new DiagramWidget(source, theme), block: true }).range(first.from, last.to));
  }
  return Decoration.set(diagrams);
}

const renderedDiagrams = StateField.define<{ theme: DiagramTheme; decorations: DecorationSet }>({
  create: (state) => {
    const theme = diagramTheme();
    return { theme, decorations: diagramDecorations(state, theme) };
  },
  update(value, tr) {
    let { theme } = value;
    for (const effect of tr.effects) if (effect.is(themeChanged)) theme = effect.value;
    if (theme !== value.theme || tr.docChanged || tr.startState.field(reveal) !== tr.state.field(reveal) || syntaxTree(tr.startState) !== syntaxTree(tr.state)) {
      return { theme, decorations: diagramDecorations(tr.state, theme) };
    }
    return value;
  },
  provide: (field) => EditorView.decorations.from(field, (value) => value.decorations),
});

const followTheme = ViewPlugin.fromClass(class {
  private readonly observer: MutationObserver;

  constructor(view: EditorView) {
    this.observer = new MutationObserver(() => {
      const theme = diagramTheme();
      if (view.state.field(renderedDiagrams).theme !== theme) view.dispatch({ effects: themeChanged.of(theme) });
    });
    this.observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  }

  destroy(): void {
    this.observer.disconnect();
  }
});

export const diagrams: Extension = [renderedDiagrams, followTheme];
