export interface Span {
  from: number;
  to: number;
}

const MARKUP = new Set(["*", "_", "`", "\\"]);
const SPACE = /\s/;
const isSpace = (char: string | undefined) => {
  if (char === undefined) return false;
  const code = char.charCodeAt(0);
  return code === 32 || (code >= 9 && code <= 13) || (code > 127 && SPACE.test(char));
};
const isSeparator = (char: string | undefined) => char !== undefined && (MARKUP.has(char) || isSpace(char));

function nextStart(doc: string, first: string, escapable: boolean, from: number): number {
  const plain = doc.indexOf(first, from);
  if (!escapable) return plain;
  const escaped = doc.indexOf(`\\${first}`, from);
  return escaped === -1 ? plain : plain === -1 ? escaped : Math.min(plain, escaped);
}

function allMatches(doc: string, first: string, escapable: boolean, matchAt: (at: number) => number | undefined): Span[] {
  const spans: Span[] = [];
  for (let at = nextStart(doc, first, escapable, 0); at !== -1; ) {
    const end = matchAt(at);
    if (end === undefined) at = nextStart(doc, first, escapable, at + 1);
    else {
      spans.push({ from: at, to: end });
      at = nextStart(doc, first, escapable, end);
    }
  }
  return spans;
}

export function exactMatches(doc: string, text: string): Span[] {
  const parts = text.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return [];
  const first = parts[0][0];
  return allMatches(doc, first, first === "<" || first === "{", (at) => {
    let index = at;
    for (const [position, part] of parts.entries()) {
      if (position > 0) {
        if (!isSpace(doc[index])) return undefined;
        while (isSpace(doc[index])) index += 1;
      }
      for (let offset = 0; offset < part.length; offset += 1) {
        const char = part[offset];
        if ((char === "<" || char === "{") && doc[index] === "\\" && doc[index + 1] === char) index += 2;
        else if (doc[index] === char) index += 1;
        else return undefined;
      }
    }
    return index;
  });
}

export function quoteMatches(doc: string, quote: string): Span[] {
  const words = quote.replace(/^#+\s*/, "").trim().split(/\s+/).map((word) => word.replace(/[*_`\\]/g, "")).filter(Boolean);
  if (!words.length) return [];
  return allMatches(doc, words[0][0], false, (at) => {
    let index = at;
    for (const [position, word] of words.entries()) {
      if (position > 0) {
        if (!isSeparator(doc[index])) return undefined;
        while (isSeparator(doc[index])) index += 1;
      }
      for (let offset = 0; offset < word.length; offset += 1) {
        if (offset > 0) while (MARKUP.has(doc[index] ?? "")) index += 1;
        if (doc[index] !== word[offset]) return undefined;
        index += 1;
      }
    }
    return index;
  });
}

function blocks(doc: string): Array<Span & { heading: boolean }> {
  const found: Array<Span & { heading: boolean }> = [];
  let open: Span | undefined;
  let fence: { char: string; length: number } | undefined;
  let at = 0;
  for (const line of doc.split("\n")) {
    const span = { from: at, to: at + line.length };
    at = span.to + 1;
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      open!.to = span.to;
      if (marker && marker[1][0] === fence.char && marker[1].length >= fence.length && !marker[2].trim()) {
        found.push({ ...open!, heading: false });
        open = fence = undefined;
      }
      continue;
    }
    if (marker && !(marker[1][0] === "`" && marker[2].includes("`"))) {
      if (open) found.push({ ...open, heading: false });
      open = span;
      fence = { char: marker[1][0], length: marker[1].length };
      continue;
    }
    if (/^ {0,3}#{1,6}(\s|$)/.test(line)) {
      if (open) found.push({ ...open, heading: false });
      found.push({ ...span, heading: true });
      open = undefined;
      continue;
    } else if (!line.trim()) {
      if (open) found.push({ ...open, heading: false });
      open = undefined;
      continue;
    }
    if (open) open.to = span.to;
    else open = span;
  }
  if (open) found.push({ ...open, heading: false });
  return found;
}

export function localScope(doc: string, anchor: Span): Span {
  const all = blocks(doc);
  if (!all.length) return { from: 0, to: doc.length };
  let first = all.findIndex((block) => block.to >= anchor.from);
  let last = all.length - 1;
  while (last > 0 && all[last].from > anchor.to) last -= 1;
  if (first < 0) first = all.length - 1;
  if (first > last) [first, last] = [last, first];
  if (first > 0 && !all[first].heading && !all[first - 1].heading) first -= 1;
  if (last < all.length - 1 && !all[last + 1].heading) last += 1;
  return { from: all[first].from, to: all[last].to };
}

export function inLocalScope(doc: string, span: Span, anchor: Span): boolean {
  const scope = localScope(doc, anchor);
  return span.from >= scope.from && span.to <= scope.to;
}

export function locateEdit(doc: string, find: string, anchor: Span): Span | "missing" | "away" | "ambiguous" {
  const matches = exactMatches(doc, find);
  if (!matches.length) return "missing";
  const local = matches.filter((match) => inLocalScope(doc, match, anchor));
  if (local.length === 1) return local[0];
  if (!local.length) return "away";
  const atPassage = local.filter((match) => match.from <= anchor.to && match.to >= anchor.from);
  return atPassage.length === 1 ? atPassage[0] : "ambiguous";
}
