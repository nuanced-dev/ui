import { isDocs, mentionRanges } from "../shared/mentions.js";
import type { Person } from "../shared/types.js";

interface MarkdownNode {
  type: string;
  value?: string;
  children?: MarkdownNode[];
  data?: Record<string, unknown>;
}

export const HOME_TAG: Person = { id: "agent:home", name: "Home" };

const LITERAL_PARENTS = new Set(["link", "linkReference", "definition"]);

function splitText(value: string, people: Person[]): MarkdownNode[] {
  const ranges = mentionRanges(value, people);
  if (!ranges.length) return [{ type: "text", value }];
  const nodes: MarkdownNode[] = [];
  let at = 0;
  for (const { from, to, person } of ranges) {
    if (from > at) nodes.push({ type: "text", value: value.slice(at, from) });
    nodes.push({ type: "text", value: value.slice(from, to), data: { hName: "span", hProperties: { className: isDocs(person) || person === HOME_TAG ? ["md-mention", "is-agent"] : ["md-mention"] } } });
    at = to;
  }
  if (at < value.length) nodes.push({ type: "text", value: value.slice(at) });
  return nodes;
}

function markMentions(node: MarkdownNode, people: Person[]): void {
  if (!node.children || LITERAL_PARENTS.has(node.type)) return;
  node.children = node.children.flatMap((child) => {
    if (child.type === "text" && child.value) return splitText(child.value, people);
    markMentions(child, people);
    return [child];
  });
}

export function remarkMentions(options: { people: Person[] }) {
  return (tree: MarkdownNode) => {
    if (options.people.length) markMentions(tree, options.people);
  };
}
