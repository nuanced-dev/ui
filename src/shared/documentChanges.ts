interface DocumentChange { from: number; to: number; insert: string }

export function documentChanges(before: string, after: string): DocumentChange[] {
  if (before === after) return [];
  const changes: DocumentChange[] = [];
  const gap = (old: string, next: string, offset: number) => {
    let from = 0;
    let end = 0;
    const limit = Math.min(old.length, next.length);
    while (from < limit && old[from] === next[from]) from++;
    while (end < limit - from && old[old.length - end - 1] === next[next.length - end - 1]) end++;
    const a = old.slice(from, old.length - end);
    const b = next.slice(from, next.length - end);
    if (!a && !b) return;
    offset += from;
    if (a.length + b.length > 100_000) {
      changes.push({ from: offset, to: offset + a.length, insert: b });
      return;
    }
    const tokens = (text: string) => text.match(/\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu) ?? [];
    const left = tokens(a), right = tokens(b);
    if ((left.length + 1) * (right.length + 1) > 40_000) {
      changes.push({ from: offset, to: offset + a.length, insert: b });
      return;
    }
    const table = Array.from({ length: left.length + 1 }, () => new Uint16Array(right.length + 1));
    for (let i = left.length - 1; i >= 0; i--)
      for (let j = right.length - 1; j >= 0; j--)
        table[i][j] = left[i] === right[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    let i = 0, j = 0, start = offset, added = "";
    const flush = () => {
      if (offset !== start || added) changes.push({ from: start, to: offset, insert: added });
      start = offset;
      added = "";
    };
    while (i < left.length || j < right.length) {
      if (i < left.length && j < right.length && left[i] === right[j]) {
        flush();
        offset += left[i++].length;
        j++;
        start = offset;
      } else if (j < right.length && (i === left.length || table[i][j + 1] >= table[i + 1][j])) added += right[j++];
      else offset += left[i++].length;
    }
    flush();
  };
  const lines = (text: string) => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const a = lines(before), b = lines(after);
  const unique = (items: string[]) => {
    const found = new Map<string, number>();
    let offset = 0;
    for (const line of items) {
      found.set(line, found.has(line) ? -1 : offset);
      offset += line.length;
    }
    return found;
  };
  const oldLines = unique(a), newLines = unique(b);
  let oldAt = 0, newAt = 0, offset = 0;
  for (const line of a) {
    const at = newLines.get(line);
    if (oldLines.get(line) === offset && at !== undefined && at >= newAt) {
      gap(before.slice(oldAt, offset), after.slice(newAt, at), oldAt);
      oldAt = offset + line.length;
      newAt = at + line.length;
    }
    offset += line.length;
  }
  gap(before.slice(oldAt), after.slice(newAt), oldAt);
  return changes;
}
