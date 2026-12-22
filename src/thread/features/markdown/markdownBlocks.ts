const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const LIST_ITEM = /^ {0,3}(?:[-*+]|\d{1,9}[.)])(?:\s|$)/;
const SPANS_BLOCKS = /^(?:\s*(?:>|[-*+]|\d{1,9}[.)])(?=\s|\[))*\s*\[[^\]\n]+\]:|^ {0,3}(?:<(?:pre|script|style|textarea)(?:\s|>|$)|<!--|<\?|<![A-Za-z]|<!\[CDATA\[)/i;

export function splitMarkdownBlocks(markdown: string): string[] {
  const lines = markdown.split("\n");
  const blocks: string[] = [];
  let blockStart = 0;
  let fence: string | undefined;
  let inList = false;
  let previousBlank = false;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const fenceMatch = FENCE.exec(line);
    if (fence) {
      if (fenceMatch && fenceMatch[1][0] === fence[0] && fenceMatch[1].length >= fence.length && line.trim() === fenceMatch[1]) {
        fence = undefined;
      }
      continue;
    }
    if (fenceMatch && !(fenceMatch[1][0] === "`" && line.slice(fenceMatch[0].length).includes("`"))) {
      fence = fenceMatch[1];
      continue;
    }
    if (SPANS_BLOCKS.test(line)) {
      return [markdown];
    }
    if (line.trim() !== "") {
      if (LIST_ITEM.test(line)) {
        inList = true;
      } else if (previousBlank && !/^\s/.test(line)) {
        inList = false;
      }
      previousBlank = false;
      continue;
    }
    previousBlank = true;
    const next = lines[index + 1];
    if (next === undefined || next.trim() === "" || /^\s/.test(next) || (inList && LIST_ITEM.test(next))) {
      continue;
    }
    blocks.push(lines.slice(blockStart, index).join("\n"));
    blockStart = index + 1;
  }
  blocks.push(lines.slice(blockStart).join("\n"));
  return blocks.filter((block) => block.trim() !== "");
}
