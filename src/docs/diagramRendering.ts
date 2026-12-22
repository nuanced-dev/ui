import DOMPurify from "dompurify";
import type { MermaidConfig } from "mermaid";

export type DiagramTheme = "dark" | "light";
export type DiagramImage = { url: string; width: number; height: number };
export type DiagramResult = { image: DiagramImage } | { error: string; retryable?: boolean };

export const MAX_DIAGRAM_SOURCE = 50_000;
const SECURE_KEYS = ["secure", "securityLevel", "startOnLoad", "maxTextSize", "maxEdges", "suppressErrorRendering", "htmlLabels", "flowchart", "dompurifyConfig", "themeCSS", "theme", "themeVariables", "fontFamily"];
const CACHE_LIMIT = 40;
const DIAGRAM_FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";

function config(theme: DiagramTheme): MermaidConfig {
  return {
    startOnLoad: false,
    securityLevel: "strict",
    htmlLabels: false,
    flowchart: { htmlLabels: false },
    suppressErrorRendering: true,
    maxTextSize: MAX_DIAGRAM_SOURCE,
    maxEdges: 500,
    secure: SECURE_KEYS,
    theme: theme === "light" ? "neutral" : "dark",
    fontFamily: DIAGRAM_FONT,
    themeVariables: { fontFamily: DIAGRAM_FONT },
  };
}

const settled = new Map<string, DiagramResult>();
const inFlight = new Map<string, Promise<DiagramResult>>();
let queue: Promise<unknown> = Promise.resolve();
let configuredTheme: DiagramTheme | undefined;
let renders = 0;
let mermaidModule: Promise<typeof import("mermaid")> | undefined;

class MermaidLoadError extends Error {}

function loadMermaid(): Promise<typeof import("mermaid")> {
  mermaidModule ??= import("mermaid").catch((error: unknown) => {
    mermaidModule = undefined;
    throw new MermaidLoadError(`Couldn’t load the diagram renderer: ${errorText(error)}`);
  });
  return mermaidModule;
}

export function diagramTheme(): DiagramTheme {
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

function cacheKey(source: string, theme: DiagramTheme): string {
  return `${theme}\n${source}`;
}

export function cachedDiagram(source: string, theme: DiagramTheme): DiagramResult | undefined {
  const key = cacheKey(source, theme);
  const result = settled.get(key);
  if (result) {
    settled.delete(key);
    settled.set(key, result);
  }
  return result;
}

export function renderDiagram(source: string, theme: DiagramTheme): Promise<DiagramResult> {
  if (source.length > MAX_DIAGRAM_SOURCE) return Promise.resolve({ error: "This diagram is too large to draw." });
  const key = cacheKey(source, theme);
  const cached = cachedDiagram(source, theme);
  if (cached) return Promise.resolve(cached);
  const pending = inFlight.get(key);
  if (pending) return pending;
  const run = queue.then(() => draw(source, theme)).then(
    (image): DiagramResult => ({ image }),
    (error: unknown): DiagramResult => ({ error: errorText(error), retryable: error instanceof MermaidLoadError }),
  ).then((result) => {
    inFlight.delete(key);
    if ("retryable" in result && result.retryable) return result;
    settled.set(key, result);
    if (settled.size > CACHE_LIMIT) settled.delete(settled.keys().next().value as string);
    return result;
  });
  inFlight.set(key, run);
  queue = run;
  return run;
}

async function draw(source: string, theme: DiagramTheme): Promise<DiagramImage> {
  const { default: mermaid } = await loadMermaid();
  if (configuredTheme !== theme) {
    mermaid.initialize(config(theme));
    configuredTheme = theme;
  }
  const id = `docs-mermaid-${++renders}`;
  try {
    const { svg } = await mermaid.render(id, source);
    return imageFromSvg(svg);
  } finally {
    document.getElementById(`d${id}`)?.remove();
    document.getElementById(id)?.remove();
  }
}

function imageFromSvg(svg: string): DiagramImage {
  const clean = DOMPurify.sanitize(svg, { USE_PROFILES: { svg: true, svgFilters: true }, ADD_TAGS: ["foreignObject"], FORBID_TAGS: ["script", "a", "use", "image"], FORBID_ATTR: ["href", "xlink:href", "onclick", "onload", "onerror"] });
  const root = new DOMParser().parseFromString(clean, "image/svg+xml").querySelector("svg");
  if (!root) throw new Error("Mermaid did not produce an SVG.");
  root.querySelectorAll("a").forEach(replaceLinkWithGroup);
  root.querySelectorAll("script").forEach((element) => element.remove());
  const [, , viewWidth, viewHeight] = (root.getAttribute("viewBox") ?? "").split(/[\s,]+/).map(Number);
  const width = Math.ceil(viewWidth! > 0 ? viewWidth! : 0);
  const height = Math.ceil(viewHeight! > 0 ? viewHeight! : 0);
  if (width > 0 && height > 0) {
    root.setAttribute("width", String(width));
    root.setAttribute("height", String(height));
  }
  root.removeAttribute("style");
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(root))}`;
  return { url, width, height };
}

function replaceLinkWithGroup(link: Element): void {
  const group = link.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "g");
  for (const { name, value } of Array.from(link.attributes)) {
    if (!/^(?:xlink:)?href$|^target$|^rel$/i.test(name)) group.setAttribute(name, value);
  }
  group.append(...Array.from(link.childNodes));
  link.replaceWith(group);
}

function errorText(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  if (text === "The source image cannot be decoded.") return "This diagram uses an image Nuanced can’t load. Diagrams can’t fetch remote images.";
  return text.trim() || "Mermaid could not parse this diagram.";
}
