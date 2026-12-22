import { GFM, parser, type BlockContext, type LeafBlock, type LeafBlockParser, type MarkdownConfig } from "@lezer/markdown";
import { jsxElementEnd } from "./jsx.js";

export const MDX_JSX = "MdxJsx";
export const MDX_ESM = "MdxEsm";
export const PREVIEW_EXTENSION = ".preview.json";

const COMPONENT_START = /^<(?:[A-Z]|>)/;
const IMPORT_START = /^import[\s{"']/;
const IMPORT = /^import\s+(?:([A-Za-z_$][\w$]*)\s*,?\s*)?(?:\{([^}]*)\}\s*)?from\s*(["'])([^"'\n]+)\3\s*;?\s*$/;

export interface PreviewImport {
  source: string;
  names: Array<{ local: string; exported: string }>;
}

export function parseImport(statement: string): PreviewImport | undefined {
  const match = IMPORT.exec(statement.trim());
  if (!match || (!match[1] && match[2] === undefined)) return undefined;
  const names: PreviewImport["names"] = [];
  if (match[1]) names.push({ local: match[1], exported: "default" });
  for (const part of (match[2] ?? "").split(",")) {
    const named = /^\s*([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?\s*$/.exec(part);
    if (named) names.push({ local: named[2] ?? named[1]!, exported: named[1]! });
    else if (part.trim()) return undefined;
  }
  return names.length ? { source: match[4]!, names } : undefined;
}

export function importStatements(block: string): PreviewImport[] | undefined {
  const statements: PreviewImport[] = [];
  let pending = "";
  for (const line of block.split(/\r\n|\n|\r/)) {
    pending = pending ? `${pending} ${line.trim()}` : line.trim();
    if (!pending) continue;
    const parsed = parseImport(pending);
    if (parsed) {
      statements.push(parsed);
      pending = "";
    }
  }
  return pending ? undefined : statements;
}

function topLevel(cx: BlockContext): boolean {
  return cx.depth === 1;
}

function endsWithAngle(text: string): boolean {
  for (let index = text.length - 1; index >= 0; index -= 1) {
    const char = text[index]!;
    if (char === ">") return true;
    if (!/\s/.test(char)) return false;
  }
  return false;
}

class JsxBlock implements LeafBlockParser {
  nextLine(cx: BlockContext, _line: unknown, leaf: LeafBlock): boolean {
    return this.complete(cx, leaf);
  }

  finish(cx: BlockContext, leaf: LeafBlock): boolean {
    return this.complete(cx, leaf);
  }

  private complete(cx: BlockContext, leaf: LeafBlock): boolean {
    if (!endsWithAngle(leaf.content)) return false;
    const end = jsxElementEnd(leaf.content, 0);
    if (end < 0 || leaf.content.slice(end).trim()) return false;
    cx.addLeafElement(leaf, cx.elt(MDX_JSX, leaf.start, leaf.start + leaf.content.length));
    return true;
  }
}

class EsmBlock implements LeafBlockParser {
  nextLine(): boolean {
    return false;
  }

  finish(cx: BlockContext, leaf: LeafBlock): boolean {
    if (!importStatements(leaf.content)) return false;
    cx.addLeafElement(leaf, cx.elt(MDX_ESM, leaf.start, leaf.start + leaf.content.length));
    return true;
  }
}

export const mdxSyntax: MarkdownConfig = {
  defineNodes: [{ name: MDX_JSX, block: true }, { name: MDX_ESM, block: true }],
  remove: ["HTMLBlock", "HTMLTag", "IndentedCode"],
  parseBlock: [
    {
      name: MDX_JSX,
      leaf: (cx, leaf) => (topLevel(cx) && COMPONENT_START.test(leaf.content) ? new JsxBlock() : null),
      endLeaf: (cx, line) => topLevel(cx) && COMPONENT_START.test(line.text.slice(line.pos)) && jsxElementEnd(line.text.slice(line.pos), 0) >= 0,
      before: "SetextHeading",
    },
    {
      name: MDX_ESM,
      leaf: (cx, leaf) => (topLevel(cx) && IMPORT_START.test(leaf.content) ? new EsmBlock() : null),
      endLeaf: (cx, line) => {
        if (!topLevel(cx)) return false;
        const parsed = parseImport(line.text.slice(line.pos));
        return Boolean(parsed && isPreviewSource(parsed.source));
      },
      before: "SetextHeading",
    },
  ],
};

export const legacyParser = parser.configure(GFM);

export function isPreviewSource(source: string): boolean {
  return source.toLowerCase().endsWith(PREVIEW_EXTENSION) && !/^[a-z][a-z0-9+.-]*:/i.test(source) && !/^[/\\]/.test(source);
}
