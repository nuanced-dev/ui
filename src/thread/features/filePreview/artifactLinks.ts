import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import { normalizeUri } from "micromark-util-sanitize-uri";
import { parsePaneLink } from "../../shared/linkTargets.js";
import { splitMarkdownBlocks } from "../markdown/markdownBlocks.js";

export interface ArtifactLink {
  href: string;
  key: string;
  standalone: boolean;
  inParagraph: boolean;
}

export const MAX_AUTO_PREVIEWS_PER_MESSAGE = 4;
const MEDIA = /\.(mp4|m4v|mov|webm|ogv|avi|mkv|wmv|flv|mpe?g|3gp|m2ts|vob|png|jpe?g|gif|webp|avif|bmp|svg)$/i;
export function isMediaPath(path: string): boolean {
  return MEDIA.test(path);
}

const NOT_TEXT = /\.(pdf|zip|gz|tgz|tar|dmg|pkg|exe|dll|dylib|so|ico)$/i;

interface MarkdownNode {
  type: string;
  url?: string;
  value?: string;
  children?: MarkdownNode[];
}
const parser = unified().use(remarkParse).use(remarkGfm);
const NO_LINKS: readonly ArtifactLink[] = [];

interface IndexedMessage {
  markdown: string;
  links: readonly ArtifactLink[];
  blocks: Map<string, readonly ArtifactLink[]>;
}

export class ArtifactLinkIndex {
  private readonly messages = new Map<string, IndexedMessage>();
  private readonly seen = new Set<string>();

  links(messageId: string, markdown: string): readonly ArtifactLink[] {
    this.seen.add(messageId);
    if (!markdown.includes("](")) {
      this.messages.delete(messageId);
      return NO_LINKS;
    }
    const previous = this.messages.get(messageId);
    if (previous?.markdown === markdown) return previous.links;
    const blocks = new Map<string, readonly ArtifactLink[]>();
    const found: ArtifactLink[] = [];
    for (const block of splitMarkdownBlocks(markdown)) {
      if (!block.includes("](")) continue;
      const links = blocks.get(block) ?? previous?.blocks.get(block) ?? blockLinks(block);
      blocks.set(block, links);
      for (const link of links) {
        if (found.length < MAX_AUTO_PREVIEWS_PER_MESSAGE && !found.some((item) => item.key === link.key)) found.push(link);
      }
    }
    this.messages.set(messageId, { markdown, links: found, blocks });
    return found;
  }

  forgetUnseen(): void {
    for (const messageId of this.messages.keys()) {
      if (!this.seen.has(messageId)) this.messages.delete(messageId);
    }
    this.seen.clear();
  }
}

function blockLinks(markdown: string): ArtifactLink[] {
  const found: ArtifactLink[] = [];
  const add = (node: MarkdownNode, standalone: boolean, inParagraph: boolean) => {
    const href = normalizeUri(node.url ?? "");
    const parsed = parsePaneLink(href);
    if (!parsed.ok || parsed.value.kind !== "file") return;
    const { path, reference } = parsed.value;
    const media = MEDIA.test(path);
    if (!media && (!standalone || reference || path.endsWith("/") || NOT_TEXT.test(path))) return;
    found.push({ href, key: path, standalone, inParagraph });
  };
  const visit = (node: MarkdownNode, root: boolean, inParagraph: boolean) => {
    if (node.type === "link" || node.type === "image") { add(node, false, inParagraph); return; }
    const rootParagraph = root && node.type === "paragraph";
    const sole = rootParagraph ? soleLink(node) : undefined;
    if (sole) { add(sole, true, true); return; }
    for (const child of node.children ?? []) visit(child, node.type === "root", inParagraph || rootParagraph);
  };
  visit(parser.parse(markdown) as MarkdownNode, false, false);
  return found;
}

function soleLink(node: MarkdownNode): MarkdownNode | undefined {
  const children = (node.children ?? []).filter((child) => !(child.type === "text" && !child.value?.trim()) && child.type !== "break");
  if (children.length !== 1) return undefined;
  const [child] = children;
  if (child.type === "link") return child;
  return child.type === "strong" || child.type === "emphasis" ? soleLink(child) : undefined;
}
