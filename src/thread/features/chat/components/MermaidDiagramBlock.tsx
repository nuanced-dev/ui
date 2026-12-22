import { useEffect, useRef, useState, useSyncExternalStore, type ReactElement, type RefObject } from "react";
import { cachedDiagram, renderDiagram, type DiagramImage, type DiagramResult, type DiagramTheme } from "../../../../docs/diagramRendering.js";
import { Button } from "../../../components/ui/button.js";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../../../components/ui/dialog.js";
import { AlertCircleIcon, MaximizeIcon } from "../../../components/ui/icons.js";
import { useClipboardCopy } from "./AssistantTextMessage.js";

const DARK_SCHEME = "(prefers-color-scheme: dark)";
const MIN_SCALE = 0.5;
const EXPANDED_MIN_SCALE = 0.75;
const RENDER_AHEAD = "800px 0px";

function subscribeToScheme(onChange: () => void): () => void {
  const media = window.matchMedia(DARK_SCHEME);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function currentScheme(): DiagramTheme {
  return window.matchMedia(DARK_SCHEME).matches ? "dark" : "light";
}

function useNearViewport(ref: RefObject<HTMLElement | null>, enabled: boolean): boolean {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!enabled || near || !element) return;
    if (typeof IntersectionObserver === "undefined") {
      setNear(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setNear(true);
    }, { root: element.closest(".chat-log"), rootMargin: RENDER_AHEAD });
    observer.observe(element);
    return () => observer.disconnect();
  }, [enabled, near, ref]);
  return near;
}

function useDiagram(source: string, theme: DiagramTheme, ref: RefObject<HTMLElement | null>): { result?: DiagramResult; retry: () => void } {
  const cached = cachedDiagram(source, theme);
  const [rendered, setRendered] = useState<{ key: string; source: string; result: DiagramResult }>();
  const [attempt, setAttempt] = useState(0);
  const key = `${theme}\n${source}\n${attempt}`;
  const near = useNearViewport(ref, !cached);
  useEffect(() => {
    if (cached) {
      setRendered({ key, source, result: cached });
      return;
    }
    if (!near) return;
    let current = true;
    void renderDiagram(source, theme).then((result) => {
      if (current) setRendered({ key, source, result });
    });
    return () => {
      current = false;
    };
  }, [cached, key, near, source, theme]);
  const previous = rendered?.source === source && "image" in rendered.result ? rendered.result : undefined;
  return { result: cached ?? (rendered?.key === key ? rendered.result : previous), retry: () => setAttempt(attempt + 1) };
}

export function MermaidDiagramBlock({ source }: { source: string }): ReactElement {
  const container = useRef<HTMLDivElement>(null);
  const theme = useSyncExternalStore(subscribeToScheme, currentScheme);
  const { result, retry } = useDiagram(source, theme, container);
  const [showSource, setShowSource] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const { copyState, handleCopy } = useClipboardCopy(source);
  const image = result && "image" in result ? result.image : undefined;
  const error = result && "error" in result ? result.error : undefined;
  const retryable = result && "error" in result && result.retryable === true;

  return (
    <div
      ref={container}
      className="assistant-diagram-block"
      data-diagram-state={image ? "rendered" : error ? "error" : "pending"}
      data-copy-state={copyState === "idle" ? undefined : copyState}
    >
      <div className="assistant-diagram-actions">
        {image ? (
          <Button type="button" variant="ghost" size="compact" className="assistant-diagram-action" aria-pressed={showSource} onClick={() => setShowSource(!showSource)}>
            {showSource ? "Diagram" : "Source"}
          </Button>
        ) : null}
        {image && !showSource ? (
          <Button type="button" variant="ghost" size="icon" className="assistant-diagram-action" aria-label="Expand diagram" onClick={() => setExpanded(true)}>
            <MaximizeIcon />
          </Button>
        ) : null}
        <Button type="button" variant="ghost" size="compact" className="assistant-diagram-action" onClick={handleCopy}>
          {copyState === "copied" ? "Copied" : copyState === "error" ? "Retry copy" : "Copy"}
        </Button>
      </div>
      {error ? (
        <div className="assistant-diagram-error" role="alert">
          <p><AlertCircleIcon /> Couldn’t render this Mermaid diagram.</p>
          <pre>{error}</pre>
          {retryable ? (
            <Button type="button" variant="secondary" size="compact" className="assistant-diagram-retry" onClick={retry}>Retry</Button>
          ) : null}
        </div>
      ) : null}
      {image && !showSource ? (
        <DiagramImageView image={image} />
      ) : (
        <pre className="assistant-diagram-source" aria-busy={!result}><code className="language-mermaid">{source}</code></pre>
      )}
      {image ? <ExpandedDiagram image={image} open={expanded} onOpenChange={setExpanded} /> : null}
    </div>
  );
}

function DiagramImageView({ image }: { image: DiagramImage }): ReactElement {
  return (
    <div className="assistant-diagram-viewport">
      <img
        className="assistant-diagram-image"
        src={image.url}
        alt="Mermaid diagram"
        width={image.width || undefined}
        height={image.height || undefined}
        style={image.width ? { minWidth: Math.round(image.width * MIN_SCALE) } : undefined}
        draggable={false}
      />
    </div>
  );
}

function ExpandedDiagram({ image, open, onOpenChange }: { image: DiagramImage; open: boolean; onOpenChange: (open: boolean) => void }): ReactElement {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="assistant-diagram-dialog w-[calc(100%-48px)] max-w-none">
        <DialogTitle className="sr-only">Mermaid diagram</DialogTitle>
        <DialogDescription className="sr-only">Full-size view of the diagram from this message.</DialogDescription>
        <div className="assistant-diagram-dialog-body">
          <img
            src={image.url}
            alt="Mermaid diagram"
            width={image.width || undefined}
            height={image.height || undefined}
            style={image.width ? { minWidth: Math.round(image.width * EXPANDED_MIN_SCALE) } : undefined}
            draggable={false}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
