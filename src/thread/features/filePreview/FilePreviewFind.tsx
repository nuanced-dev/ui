import { Input } from "../../components/ui/input.js";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { EditorView } from "@codemirror/view";
import { Button } from "../../components/ui/button.js";
import { ChevronDownIcon, ChevronUpIcon, XIcon } from "../../components/ui/icons.js";
import { collectTextNodes, findMatches, highlightRegistry, matchRange, setFindMatches } from "./findInPreview.js";

const MATCH_HIGHLIGHT = "file-preview-find-match";
const CURRENT_HIGHLIGHT = "file-preview-find-current";

function scrollRangeIntoView(container: HTMLElement, range: Range) {
  for (let element = range.startContainer.parentElement; element && element !== container; element = element.parentElement) {
    if (element.scrollWidth <= element.clientWidth) continue;
    const box = element.getBoundingClientRect();
    const match = range.getBoundingClientRect();
    if (match.left < box.left || match.right > box.right) element.scrollLeft += match.left - box.left - element.clientWidth / 2;
  }
  const rect = range.getBoundingClientRect();
  const view = container.getBoundingClientRect();
  if (rect.top < view.top || rect.bottom > view.bottom) {
    container.scrollTop += rect.top - view.top - container.clientHeight / 2;
  }
}

export function FilePreviewFind({ mode, text, preview, editor, focusToken, onClose }: {
  mode: "preview" | "source";
  text: string;
  preview: RefObject<HTMLDivElement | null>;
  editor?: EditorView;
  focusToken: number;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [previewResult, setPreviewResult] = useState({ count: 0, limited: false });
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [focusToken]);

  const sourceResult = useMemo(() => mode === "source" ? findMatches(text, query) : undefined, [mode, text, query]);
  const sourceMatches = useMemo(() => sourceResult?.matches ?? [], [sourceResult]);
  const count = sourceResult ? sourceMatches.length : previewResult.count;
  const limited = sourceResult ? sourceResult.limited : previewResult.limited;
  const current = count ? Math.min(index, count - 1) : -1;

  useEffect(() => {
    if (mode !== "source" || !editor || !editor.dom.isConnected) return;
    const scroll = current >= 0 ? [EditorView.scrollIntoView(sourceMatches[current].from, { y: "center" })] : [];
    editor.dispatch({ effects: [setFindMatches.of({ matches: sourceMatches, current }), ...scroll] });
  }, [mode, editor, sourceMatches, current]);
  useEffect(() => {
    if (mode !== "source" || !editor) return;
    return () => {
      if (editor.dom.isConnected) editor.dispatch({ effects: setFindMatches.of({ matches: [], current: -1 }) });
    };
  }, [mode, editor]);

  useEffect(() => {
    if (mode !== "preview") return;
    const container = preview.current;
    const registry = highlightRegistry();
    if (!container || !registry) return;
    const visible = collectTextNodes(container);
    const { matches, limited } = findMatches(visible.text, query);
    setPreviewResult({ count: matches.length, limited });
    const currentMatch = matches.length ? Math.min(index, matches.length - 1) : -1;
    const ranges = matches.map((match) => matchRange(visible, match));
    registry.set(MATCH_HIGHLIGHT, ranges.filter((_, position) => position !== currentMatch));
    if (currentMatch >= 0) {
      registry.set(CURRENT_HIGHLIGHT, [ranges[currentMatch]]);
      scrollRangeIntoView(container, ranges[currentMatch]);
    } else registry.delete(CURRENT_HIGHLIGHT);
    return () => {
      registry.delete(MATCH_HIGHLIGHT);
      registry.delete(CURRENT_HIGHLIGHT);
    };
  }, [mode, preview, text, query, index]);

  const step = (delta: number) => {
    if (count) setIndex((Math.max(current, 0) + delta + count) % count);
  };
  return <div className="file-preview-find" data-testid="file-preview-find" onKeyDown={(event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
  }}>
    <Input appearance="find" ref={input} type="text" value={query} placeholder="Find" aria-label="Find in document" spellCheck={false}
      onChange={(event) => {
        setQuery(event.target.value);
        setIndex(0);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          step(event.shiftKey ? -1 : 1);
        }
      }} />
    <span className="file-preview-find-count" aria-live="polite">{query ? count ? `${current + 1} of ${count}${limited ? "+" : ""}` : "No matches" : ""}</span>
    <Button type="button" variant="icon" size="icon" className="file-preview-find-button" aria-label="Previous match" title="Previous match"
      disabled={!count} onClick={() => step(-1)}>
      <ChevronUpIcon className="size-3.5" />
    </Button>
    <Button type="button" variant="icon" size="icon" className="file-preview-find-button" aria-label="Next match" title="Next match"
      disabled={!count} onClick={() => step(1)}>
      <ChevronDownIcon className="size-3.5" />
    </Button>
    <Button type="button" variant="icon" size="icon" className="file-preview-find-button" aria-label="Close find" title="Close"
      onClick={onClose}>
      <XIcon className="size-3.5" />
    </Button>
  </div>;
}
