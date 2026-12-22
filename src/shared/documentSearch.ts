export interface DocumentSearchOptions {
  caseSensitive?: boolean;
  wholeWord?: boolean;
}

export interface DocumentSearchRange {
  from: number;
  to: number;
}

const WORD_CHARACTER = "[\\p{L}\\p{N}\\p{M}\\p{Pc}\\u200c\\u200d]";
const SCAN_WINDOW = 1 << 16;

function isLeadSurrogate(unit: number) {
  return unit >= 0xd800 && unit <= 0xdbff;
}

function isTrailSurrogate(unit: number) {
  return unit >= 0xdc00 && unit <= 0xdfff;
}

function* scanDocument(content: string, query: string, options: DocumentSearchOptions, window: number) {
  if (!query) return;
  const literal = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = options.wholeWord ? `(?<!${WORD_CHARACTER})${literal}(?!${WORD_CHARACTER})` : literal;
  const expression = new RegExp(pattern, options.caseSensitive ? "gu" : "giu");
  const margin = 2 * query.length + 2;
  let position = 0;
  while (position < content.length) {
    let windowEnd = position + window;
    if (windowEnd < content.length && isTrailSurrogate(content.charCodeAt(windowEnd)) && isLeadSurrogate(content.charCodeAt(windowEnd - 1))) windowEnd += 1;
    const sliceStart = Math.max(0, position - 2);
    const slice = content.slice(sliceStart, windowEnd + margin);
    expression.lastIndex = position - sliceStart;
    for (let match = expression.exec(slice); match; match = expression.exec(slice)) {
      const from = match.index + sliceStart;
      if (from >= windowEnd) break;
      position = from + match[0].length;
      yield { from, to: position };
    }
    position = Math.max(position, windowEnd);
    yield position;
  }
}

export function* findDocumentMatches(content: string, query: string, options: DocumentSearchOptions = {}): IterableIterator<DocumentSearchRange> {
  for (const found of scanDocument(content, query, options, SCAN_WINDOW)) {
    if (typeof found !== "number") yield found;
  }
}
