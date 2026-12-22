import { StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";

export interface FindMatch { from: number; to: number }

export const MAX_FIND_MATCHES = 999;

export interface FindResult { matches: FindMatch[]; limited: boolean }

function foldCase(text: string) {
  let folded = "";
  const starts: number[] = [];
  const ends: number[] = [];
  let offset = 0;
  for (const character of text) {
    const lower = character.toLowerCase().replace(/ς/g, "σ");
    for (let unit = 0; unit < lower.length; unit++) {
      starts.push(offset);
      ends.push(offset + character.length);
    }
    folded += lower;
    offset += character.length;
  }
  return { folded, starts, ends };
}

export function findMatches(text: string, query: string): FindResult {
  const matches: FindMatch[] = [];
  if (!query) return { matches, limited: false };
  const { folded, starts, ends } = foldCase(text);
  const needle = foldCase(query).folded;
  for (let from = folded.indexOf(needle); from !== -1; from = folded.indexOf(needle, from + needle.length)) {
    if (matches.length === MAX_FIND_MATCHES) return { matches, limited: true };
    matches.push({ from: starts[from], to: ends[from + needle.length - 1] });
  }
  return { matches, limited: false };
}

export const setFindMatches = StateEffect.define<{ matches: FindMatch[]; current: number }>();
const matchMark = Decoration.mark({ class: "file-preview-find-match" });
const currentMark = Decoration.mark({ class: "file-preview-find-match file-preview-find-current" });
export const findMatchHighlighter = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(decorations, transaction) {
    decorations = decorations.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (!effect.is(setFindMatches)) continue;
      const limit = transaction.newDoc.length;
      decorations = Decoration.set(effect.value.matches
        .filter((match) => match.to <= limit)
        .map((match, position) => (position === effect.value.current ? currentMark : matchMark).range(match.from, match.to)));
    }
    return decorations;
  },
  provide: (field) => EditorView.decorations.from(field)
});

export interface TextIndex { text: string; nodes: Text[]; starts: number[] }

const TEXT_BLOCKS = "p, li, td, th, pre, h1, h2, h3, h4, h5, h6, blockquote, dt, dd, caption, figcaption, div";

export function collectTextNodes(container: HTMLElement): TextIndex {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  const starts: number[] = [];
  let text = "";
  let previousBlock: Element | null | undefined;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const block = node.parentElement?.closest(TEXT_BLOCKS) ?? null;
    if (previousBlock !== undefined && block !== previousBlock) text += "\n";
    previousBlock = block;
    nodes.push(node as Text);
    starts.push(text.length);
    text += node.nodeValue ?? "";
  }
  return { text, nodes, starts };
}

export function matchRange(index: TextIndex, match: FindMatch): Range {
  const nodeAt = (offset: number) => {
    let at = 0;
    while (at + 1 < index.starts.length && index.starts[at + 1] <= offset) at++;
    return at;
  };
  const range = document.createRange();
  const startNode = nodeAt(match.from);
  range.setStart(index.nodes[startNode], match.from - index.starts[startNode]);
  const endNode = nodeAt(Math.max(match.from, match.to - 1));
  range.setEnd(index.nodes[endNode], match.to - index.starts[endNode]);
  return range;
}

export interface HighlightRegistry {
  set(name: string, ranges: Range[]): void;
  delete(name: string): void;
}

export function highlightRegistry(): HighlightRegistry | undefined {
  const highlights = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights;
  const Highlight = (globalThis as unknown as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight;
  if (!highlights || !Highlight) return undefined;
  return {
    set: (name, ranges) => highlights.set(name, new Highlight(...ranges)),
    delete: (name) => highlights.delete(name)
  };
}
