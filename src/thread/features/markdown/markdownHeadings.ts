import { parsePaneLink } from "../../shared/linkTargets.js";

interface MarkdownNode {
  type: string;
  value?: string;
  children?: MarkdownNode[];
  data?: { hProperties?: Record<string, unknown> };
}

export function remarkHeadingIds() {
  return (tree: MarkdownNode): void => {
    const used = new Set<string>();
    const text = (node: MarkdownNode): string => node.value ?? (node.children ?? []).map(text).join("");
    const visit = (node: MarkdownNode) => {
      if (node.type === "heading") {
        const base = text(node).toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-") || "section";
        let id = base;
        for (let suffix = 1; used.has(id); suffix++) id = `${base}-${suffix}`;
        used.add(id);
        node.data = { ...node.data, hProperties: { ...node.data?.hProperties, id } };
      }
      node.children?.forEach(visit);
    };
    visit(tree);
  };
}

export function markdownUrlTransform(url: string, key: string): string {
  if (key !== "href") return "";
  const parsed = parsePaneLink(url);
  return parsed.ok || parsed.code === "invalid_reference" ? url : "";
}
