export interface ChatVisualization {
  id: string;
  workspaceId: string;
  threadId: string;
  title: string;
  height?: number;
  inline?: boolean;
}

const MARKER_SOURCE = String.raw`<!--\s*visualization:([a-zA-Z0-9_-]{1,100})\s*-->`;
const SOLE_MARKER = new RegExp(String.raw`^\s*${MARKER_SOURCE}\s*$`);
const MARKER_LINE = new RegExp(String.raw`^[ \t]*${MARKER_SOURCE}[ \t]*(?:\r?\n|$)`, "gm");
const ANY_MARKER = new RegExp(MARKER_SOURCE, "g");

export function visualizationMarkerId(html: string): string | undefined {
  return SOLE_MARKER.exec(html)?.[1];
}

export function visualizationMarkerIds(markdown: string): string[] {
  if (!markdown.includes("<!--")) return [];
  return [...markdown.matchAll(ANY_MARKER)].map((match) => match[1]);
}

export function stripVisualizationMarkers(text: string): string {
  if (!text.includes("<!--")) return text;
  return text.replace(MARKER_LINE, "").replace(ANY_MARKER, "").replace(/\n{3,}/g, "\n\n").trim();
}
