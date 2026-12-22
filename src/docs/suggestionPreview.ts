import { markdownLanguage } from "@codemirror/lang-markdown";

export interface PreviewPart {
  text: string;
  heading?: number;
}

export function suggestionPreview(text: string): (from: number, to: number) => PreviewPart[] {
  const headings: Array<{ from: number; to: number; level: number }> = [];
  markdownLanguage.parser.parse(text).iterate({
    enter(node) {
      const match = /^(?:ATX|Setext)Heading(\d)$/.exec(node.name);
      if (match) headings.push({ from: node.from, to: node.to, level: Number(match[1]) });
    },
  });
  return (from, to) => {
    const parts: PreviewPart[] = [];
    let position = from;
    for (const heading of headings) {
      if (heading.to <= position) continue;
      if (heading.from >= to) break;
      if (heading.from > position) parts.push({ text: text.slice(position, heading.from) });
      const end = Math.min(to, heading.to);
      parts.push({ text: text.slice(Math.max(position, heading.from), end), heading: heading.level });
      position = end;
    }
    if (position < to) parts.push({ text: text.slice(position, to) });
    return parts;
  };
}

export const previewClass = (part: PreviewPart) => part.heading ? `md-h${part.heading}` : "sg-preview-body";
