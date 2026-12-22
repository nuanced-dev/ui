const NAME_START = /[A-Za-z_$]/;

function skipQuoted(source: string, at: number): number {
  const quote = source[at]!;
  for (let index = at + 1; index < source.length; index += 1) {
    if (source[index] === "\\") index += 1;
    else if (source[index] === quote) return index + 1;
  }
  return -1;
}

function skipBraces(source: string, at: number): number {
  let index = at + 1;
  while (index < source.length) {
    const char = source[index]!;
    if (char === "}") return index + 1;
    if (char === "{") index = skipBraces(source, index);
    else if (char === '"' || char === "'" || char === "`") index = skipQuoted(source, index);
    else if (char === "/" && source[index + 1] === "*") {
      const end = source.indexOf("*/", index + 2);
      index = end < 0 ? -1 : end + 2;
    } else if (char === "/" && source[index + 1] === "/") {
      const end = source.indexOf("\n", index);
      index = end < 0 ? -1 : end;
    } else if (char === "<" && /[A-Za-z>]/.test(source[index + 1] ?? "")) index = jsxElementEnd(source, index);
    else index += 1;
    if (index < 0) return -1;
  }
  return -1;
}

export function jsxElementEnd(source: string, at: number): number {
  if (source[at] !== "<") return -1;
  let index = at + 1;
  const fragment = source[index] === ">";
  if (!fragment && !NAME_START.test(source[index] ?? "")) return -1;
  while (index < source.length) {
    const char = source[index]!;
    if (char === "/" && source[index + 1] === ">") return index + 2;
    if (char === ">") {
      index += 1;
      break;
    }
    if (char === "{") index = skipBraces(source, index);
    else if (char === '"' || char === "'") {
      const end = source.indexOf(char, index + 1);
      index = end < 0 ? -1 : end + 1;
    } else index += 1;
    if (index < 0) return -1;
  }
  while (index < source.length) {
    const char = source[index]!;
    if (char === "<" && source[index + 1] === "/") {
      const end = source.indexOf(">", index);
      return end < 0 ? -1 : end + 1;
    }
    if (char === "<") index = jsxElementEnd(source, index);
    else if (char === "{") index = skipBraces(source, index);
    else index += 1;
    if (index < 0) return -1;
  }
  return -1;
}
