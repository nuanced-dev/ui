import type { SyntaxNode } from "@lezer/common";
import { legacyParser } from "./syntax.js";

export interface TextChange {
  from: number;
  to: number;
  insert: string;
}

export interface MdxConversion {
  text: string;
  changes: TextChange[];
}

const MDX_SENSITIVE = /[<{]/;
const LITERAL_MARKUP = /[\\`*_[\]<{~]|&(?=#?\w+;)/g;
const HTML_BLOCKS = new Set(["HTMLBlock", "CommentBlock", "ProcessingInstructionBlock"]);
const HTML_INLINE = new Set(["HTMLTag", "Comment", "ProcessingInstruction"]);
const BARE_URL = /^https?:\/\/[A-Za-z0-9.-]+(?::\d+)?(?:[/?#][A-Za-z0-9\-._/?#=%+:@,;!$'()&]*)?$/;
const MODULE_STATEMENT = /^(?:import|export) /;
const STATEMENT_BLOCKS = /^(?:Paragraph|SetextHeading\d|Table)$/;

function frontMatterEnd(source: string): number {
  const opening = /^---[ \t]*\r?\n/.exec(source);
  if (!opening) return 0;
  const closing = /\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(source.slice(opening[0].length - 1));
  return closing ? opening[0].length - 1 + closing.index + closing[0].length : 0;
}

function fenceFor(content: string): string {
  let longest = 0;
  for (const run of content.match(/`+/g) ?? []) longest = Math.max(longest, run.length);
  return "`".repeat(Math.max(3, longest + 1));
}

function balanced(text: string): boolean {
  let depth = 0;
  for (const char of text) {
    if (char === "(") depth += 1;
    else if (char === ")" && (depth -= 1) < 0) return false;
  }
  return depth === 0;
}

export function convertMarkdownToMdx(source: string): MdxConversion {
  if (!MDX_SENSITIVE.test(source) && !/(^|\n)(?:import|export) /.test(source) && !/(^|\n)(?: {4}|\t)/.test(source)) return { text: source, changes: [] };
  const lineBreak = source.includes("\r\n") ? "\r\n" : "\n";
  const changes: TextChange[] = [];
  const shields: Array<[number, number]> = [];
  const shield = (from: number, to: number) => {
    if (to > from) shields.push([from, to]);
  };
  const lineStart = (at: number) => source.lastIndexOf("\n", at - 1) + 1;
  const continuation = (lead: string) => lead.replace(/[^>\s]/g, " ");
  const escapeWithin = (from: number, to: number) => {
    for (const match of source.slice(from, to).matchAll(LITERAL_MARKUP)) changes.push({ from: from + match.index, to: from + match.index, insert: "\\" });
  };
  const linkTo = (from: number, to: number, textFrom: number, textTo: number, destination: string) => {
    changes.push({ from, to: textFrom, insert: "[" });
    escapeWithin(textFrom, textTo);
    changes.push({ from: textTo, to, insert: `](${destination.replace(/[\\()]/g, "\\$&")})` });
  };

  const matter = frontMatterEnd(source);
  shield(0, matter);

  const fenceBlock = (node: SyntaxNode, info: string) => {
    const start = lineStart(node.from);
    const prefix = continuation(source.slice(start, node.from));
    const fence = fenceFor(source.slice(node.from, node.to));
    changes.push({ from: node.from, to: node.from, insert: `${fence}${info}${lineBreak}${prefix}` });
    changes.push({ from: node.to, to: node.to, insert: `${lineBreak}${prefix}${fence}` });
    shield(node.from, node.to);
  };

  const fenceIndented = (node: SyntaxNode) => {
    const start = lineStart(node.from);
    const lead = source.slice(start, node.from);
    const fence = fenceFor(source.slice(node.from, node.to));
    shield(start, node.to);
    if (!lead.endsWith("    ")) {
      const prefix = continuation(lead.trimEnd());
      changes.push({ from: start, to: start, insert: `${prefix}${fence}${lineBreak}` });
      changes.push({ from: node.to, to: node.to, insert: `${lineBreak}${prefix}${fence}` });
      return;
    }
    const prefix = continuation(lead.slice(0, -4));
    changes.push({ from: node.from - 4, to: node.from, insert: `${fence}${lineBreak}${prefix}` });
    for (let at = source.indexOf("\n", node.from); at >= 0 && at < node.to; at = source.indexOf("\n", at + 1)) {
      const line = at + 1;
      if (source.startsWith(`${prefix}    `, line)) changes.push({ from: line + prefix.length, to: line + prefix.length + 4, insert: "" });
    }
    changes.push({ from: node.to, to: node.to, insert: `${lineBreak}${prefix}${fence}` });
  };

  legacyParser.parse(source).iterate({
    enter: (ref) => {
      const node = ref.node;
      if (node.to <= matter) return false;
      const name = node.name;
      if (STATEMENT_BLOCKS.test(name) && node.parent?.name === "Document" && node.from === lineStart(node.from) && MODULE_STATEMENT.test(source.slice(node.from, node.from + 7))) {
        changes.push({ from: node.from, to: node.from, insert: " " });
      }
      if (name === "FencedCode" || name === "InlineCode" || name === "LinkReference" || name === "Escape") {
        shield(node.from, node.to);
        return false;
      }
      if (name === "CodeBlock") {
        fenceIndented(node);
        return false;
      }
      if (HTML_BLOCKS.has(name)) {
        fenceBlock(node, "html");
        return false;
      }
      if (HTML_INLINE.has(name)) {
        escapeWithin(node.from, node.to);
        shield(node.from, node.to);
        return false;
      }
      if (name === "Autolink") {
        const inner = source.slice(node.from + 1, node.to - 1);
        const before = source[node.from - 1] ?? "\n";
        const after = source[node.to] ?? "\n";
        shield(node.from, node.to);
        if (BARE_URL.test(inner) && /[A-Za-z0-9/]$/.test(inner) && balanced(inner) && /[\s(]/.test(before) && /[\s.,:;!?)"']/.test(after)) {
          changes.push({ from: node.from, to: node.from + 1, insert: "" }, { from: node.to - 1, to: node.to, insert: "" });
        } else {
          const destination = /^[a-z][-\w+.]*:/i.test(inner) ? inner : `mailto:${inner}`;
          linkTo(node.from, node.to, node.from + 1, node.to - 1, destination);
        }
        return false;
      }
      if (name === "URL" || name === "LinkTitle") {
        const parent = node.parent?.name;
        const text = source.slice(node.from, node.to);
        if (name === "URL" && parent !== "Link" && parent !== "Image" && MDX_SENSITIVE.test(text)) linkTo(node.from, node.to, node.from, node.to, text);
        shield(node.from, node.to);
        return false;
      }
      return undefined;
    },
  });

  shields.sort((left, right) => left[0] - right[0]);
  let shieldIndex = 0;
  const shielded = (at: number) => {
    while (shieldIndex < shields.length && shields[shieldIndex]![1] <= at) shieldIndex += 1;
    return shieldIndex < shields.length && shields[shieldIndex]![0] <= at;
  };
  for (let at = matter; at < source.length; at += 1) {
    const char = source[at];
    if ((char === "<" || char === "{") && !shielded(at)) changes.push({ from: at, to: at, insert: "\\" });
  }

  if (!changes.length) return { text: source, changes };
  changes.sort((left, right) => left.from - right.from || left.to - right.to);
  return { text: applyChanges(source, changes), changes };
}

export function applyChanges(source: string, changes: readonly TextChange[]): string {
  let text = "";
  let at = 0;
  for (const change of changes) {
    text += source.slice(at, change.from) + change.insert;
    at = change.to;
  }
  return text + source.slice(at);
}
