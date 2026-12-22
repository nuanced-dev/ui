import { markdownLanguage } from "@codemirror/lang-markdown";
import type { SyntaxNode } from "@lezer/common";
import { plainAlt } from "./editorImages.js";

const CELL_STYLES: Record<string, string> = {
  Emphasis: "md-em",
  StrongEmphasis: "md-strong",
  Strikethrough: "md-strike",
  InlineCode: "md-code",
  Link: "md-link",
  Autolink: "md-link",
};
const CELL_MARKUP = new Set(["EmphasisMark", "StrikethroughMark", "CodeMark", "LinkMark", "LinkLabel", "LinkTitle"]);

export const CELL_DOCUMENT_LINK = "md-doc-link";
export type CellLinkLabel = (url: string) => string | undefined;

function renderCellContent(parent: HTMLElement, source: string, node: SyntaxNode, from: number, to: number, linkLabel: CellLinkLabel): void {
  let at = from;
  const flush = (until: number) => {
    if (until > at) parent.appendChild(document.createTextNode(source.slice(at, until)));
    at = Math.max(at, until);
  };
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.to <= at || child.from >= to) continue;
    flush(child.from);
    if (child.name === "Escape") {
      parent.appendChild(document.createTextNode(source.slice(child.from + 1, child.to)));
    } else if (child.name === "Image") {
      const marks = child.getChildren("LinkMark");
      const alt = marks.length >= 2 ? plainAlt(source.slice(marks[0].to, marks[1].from)) : "";
      const label = parent.appendChild(document.createElement("span"));
      label.className = "md-image-label";
      label.textContent = `[${alt || "image"}]`;
    } else if (child.name === "URL") {
      if (node.name !== "Link") {
        const url = source.slice(child.from, child.to);
        const label = linkLabel(url);
        const link = parent.appendChild(document.createElement("span"));
        link.className = label ? `md-link ${CELL_DOCUMENT_LINK}` : "md-link";
        link.textContent = label ?? url;
        link.dataset.url = url;
        if (label) link.title = url;
      }
    } else if (CELL_STYLES[child.name]) {
      const span = parent.appendChild(document.createElement("span"));
      span.className = CELL_STYLES[child.name];
      if (child.name === "Link") {
        const url = child.getChild("URL");
        if (url) span.title = span.dataset.url = source.slice(url.from, url.to);
      }
      renderCellContent(span, source, child, child.from, child.to, linkLabel);
    } else if (!CELL_MARKUP.has(child.name)) {
      renderCellContent(parent, source, child, child.from, child.to, linkLabel);
    }
    at = Math.max(at, child.to);
  }
  flush(to);
}

interface CellSegment {
  from: number;
  to: number;
  node: SyntaxNode | null;
}

export interface TableRow {
  from: number;
  to: number;
  cells: CellSegment[];
}

export interface TableModel {
  source: string;
  alignments: (string | undefined)[];
  rows: TableRow[];
  columns: number;
}

export interface CellChange {
  from: number;
  to: number;
  insert: string;
}

function rowCells(source: string, row: SyntaxNode): CellSegment[] {
  const pipes = row.getChildren("TableDelimiter");
  const cells = row.getChildren("TableCell");
  const bounds = [row.from, ...pipes.flatMap((pipe) => [pipe.from, pipe.to]), row.to];
  const segments: CellSegment[] = [];
  for (let index = 0; index + 1 < bounds.length; index += 2) segments.push({ from: bounds[index], to: bounds[index + 1], node: null });
  const blank = (segment: CellSegment) => !source.slice(segment.from, segment.to).trim();
  if (pipes.length && blank(segments[0])) segments.shift();
  if (pipes.length && segments.length && blank(segments[segments.length - 1])) segments.pop();
  let cell = 0;
  for (const segment of segments) {
    if (cell < cells.length && cells[cell].from >= segment.from && cells[cell].to <= segment.to) segment.node = cells[cell++];
  }
  return segments;
}

function columnAlignments(delimiter: string): (string | undefined)[] {
  return delimiter
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((column) => {
      const spec = column.trim();
      const left = spec.startsWith(":");
      const right = spec.endsWith(":");
      return left && right ? "center" : right ? "right" : left ? "left" : undefined;
    });
}

export function parseTable(source: string): TableModel | null {
  const table = markdownLanguage.parser.parse(source).topNode.getChild("Table");
  const header = table?.getChild("TableHeader");
  if (!table || !header) return null;
  const delimiter = table.getChild("TableDelimiter");
  const alignments = delimiter ? columnAlignments(source.slice(delimiter.from, delimiter.to)) : [];
  const rows = [header, ...table.getChildren("TableRow")].map((row) => ({ from: row.from, to: row.to, cells: rowCells(source, row) }));
  const columns = Math.max(alignments.length, ...rows.map((row) => row.cells.length));
  return { source, alignments, rows, columns };
}

export function cellOffset(model: TableModel, row: number, column: number): number {
  const line = model.rows[row];
  const segment = line.cells[column];
  return segment ? segment.node?.from ?? segment.from : line.to;
}

export function fillCell(cell: HTMLElement, model: TableModel, row: number, column: number, linkLabel: CellLinkLabel): void {
  cell.replaceChildren();
  const node = model.rows[row].cells[column]?.node;
  if (node) renderCellContent(cell, model.source, node, node.from, node.to, linkLabel);
}

export function cellSource(model: TableModel, row: number, column: number): string {
  const node = model.rows[row]?.cells[column]?.node;
  return node ? model.source.slice(node.from, node.to) : "";
}

export function escapeCell(text: string): string {
  const escaped = text.replace(/\r?\n|\r/g, " ").replace(/\\.|\|/g, (match) => (match === "|" ? "\\|" : match));
  const trailing = /\\*$/.exec(escaped)![0].length;
  return trailing % 2 ? `${escaped} ` : escaped;
}

function narrowed(source: string, from: number, to: number, insert: string): CellChange | null {
  const current = source.slice(from, to);
  if (current === insert) return null;
  let start = 0;
  while (start < current.length && start < insert.length && current[start] === insert[start]) start += 1;
  let end = 0;
  while (end < current.length - start && end < insert.length - start && current[current.length - 1 - end] === insert[insert.length - 1 - end]) end += 1;
  return { from: from + start, to: to - end, insert: insert.slice(start, insert.length - end) };
}

export function cellChange(model: TableModel, row: number, column: number, text: string): CellChange | null {
  const line = model.rows[row];
  if (!line) return null;
  const segment = line.cells[column];
  const content = escapeCell(text).trim();
  if (segment?.node) return narrowed(model.source, segment.node.from, segment.node.to, content);
  if (!content) return null;
  if (segment) return narrowed(model.source, segment.from, segment.to, ` ${content} `);
  const piped = model.source.slice(line.from, line.to).trimEnd().endsWith("|");
  let insert = "";
  for (let index = line.cells.length; index <= column; index += 1) {
    const value = index === column ? content : "";
    insert += piped ? ` ${value} |` : ` | ${value}`;
  }
  return { from: line.to, to: line.to, insert };
}

export function sameCellText(model: TableModel, row: number, column: number, text: string): boolean {
  return cellSource(model, row, column) === escapeCell(text).trim();
}
