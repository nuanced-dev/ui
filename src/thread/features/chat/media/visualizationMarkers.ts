import { visualizationMarkerId } from "../../../../models/thread/visualizations.js";

export const VISUALIZATION_SLOT_TAG = "nuanced-visualization";
export const VISUALIZATION_SLOT_ID = "data-visualization-id";

type MarkdownNode = {
  type: string;
  value?: string;
  children?: MarkdownNode[];
  data?: Record<string, unknown>;
};

function slot(id: string): MarkdownNode {
  return { type: "visualizationSlot", children: [], data: { hName: VISUALIZATION_SLOT_TAG, hProperties: { dataVisualizationId: id } } };
}

function isComment(node: MarkdownNode): boolean {
  return node.type === "html" && /^\s*<!--/.test(node.value ?? "");
}

function splitParagraph(paragraph: MarkdownNode): MarkdownNode[] {
  const out: MarkdownNode[] = [];
  let run: MarkdownNode[] = [];
  const flush = () => {
    if (run.some((child) => child.type !== "break" && !(child.type === "text" && !child.value?.trim()))) out.push({ ...paragraph, children: run });
    run = [];
  };
  for (const child of paragraph.children ?? []) {
    const id = child.type === "html" ? visualizationMarkerId(child.value ?? "") : undefined;
    if (id) {
      flush();
      out.push(slot(id));
    } else if (!isComment(child)) run.push(child);
  }
  flush();
  return out;
}

function rewrite(node: MarkdownNode): void {
  if (!node.children) return;
  node.children = node.children.flatMap((child) => {
    if (child.type === "html") {
      const id = visualizationMarkerId(child.value ?? "");
      if (id) return [slot(id)];
      return isComment(child) ? [] : [child];
    }
    if (child.type === "paragraph" && child.children?.some((inner) => inner.type === "html")) return splitParagraph(child);
    rewrite(child);
    return [child];
  });
}

export function remarkVisualizationMarkers() {
  return (tree: MarkdownNode) => rewrite(tree);
}
