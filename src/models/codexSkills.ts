export interface CodexSkillInterfaceInfo {
  displayName?: string;
  shortDescription?: string;
}

export interface CodexSkillWorkspace {
  id: string;
  name: string;
  prefix: string;
}

export interface CodexSkillSummary {
  cwd: string;
  name: string;
  path: string;
  description: string;
  enabled: boolean;
  scope?: string;
  pluginId?: string;
  dependencies?: { tools: CodexSkillToolDependency[] };
  interface?: CodexSkillInterfaceInfo;
  workspace?: CodexSkillWorkspace;
}

export interface CodexSkillToolDependency {
  type: string;
  value: string;
}

export interface ResolvedSkillMention {
  name: string;
  path: string;
  pluginId?: string;
  dependencies?: { tools: CodexSkillToolDependency[] };
  displayName?: string;
  workspacePrefix?: string;
}

export interface CodexSkillToken {
  start: number;
  end: number;
  raw: string;
  name: string;
}

export interface ActiveCodexSkillToken extends CodexSkillToken {
  query: string;
}

export interface ResolvedCodexSkillToken extends CodexSkillToken {
  skill: CodexSkillSummary;
}

export type SkillTranscriptSegment =
  | { type: "text"; text: string }
  | { type: "skill"; skill: ResolvedSkillMention; rawText: string };

const SKILL_NAME_ACRONYMS = new Map([
  ["api", "API"],
  ["ci", "CI"],
  ["cli", "CLI"],
  ["css", "CSS"],
  ["e2e", "E2E"],
  ["gh", "GH"],
  ["html", "HTML"],
  ["js", "JS"],
  ["mcp", "MCP"],
  ["pr", "PR"],
  ["ts", "TS"],
  ["ui", "UI"],
  ["ux", "UX"]
]);

export function sortCodexSkills(skills: readonly CodexSkillSummary[]): CodexSkillSummary[] {
  return [...skills].sort((left, right) => {
    const byName = getCodexSkillMentionName(left).localeCompare(getCodexSkillMentionName(right), undefined, { sensitivity: "base" });
    if (byName !== 0) {
      return byName;
    }
    return left.path.localeCompare(right.path, undefined, { sensitivity: "base" });
  });
}

export function filterCodexSkills(skills: readonly CodexSkillSummary[], query: string): CodexSkillSummary[] {
  const normalizedQuery = query.trim().toLowerCase();
  const pickable = skills.filter((skill) => skill.enabled && isCodexSkillPickable(skill));
  if (!normalizedQuery) {
    return sortCodexSkills(pickable);
  }

  return sortCodexSkills(
    pickable.filter((skill) =>
      getCodexSkillMatchKeys(skill).some((key) => key.toLowerCase().startsWith(normalizedQuery))
    )
  );
}

export function isCodexSkillPickable(skill: Pick<CodexSkillSummary, "scope" | "pluginId">): boolean {
  return skill.scope !== "system" && !skill.pluginId;
}

export function getCodexSkillMatchKeys(skill: Pick<CodexSkillSummary, "name" | "interface" | "workspace">): string[] {
  const name = getCodexSkillMentionName(skill);
  const keys = [getCodexSkillDisplayName(skill), name];
  if (skill.workspace) {
    keys.push(getCodexSkillDisplayName({ name: skill.name, interface: skill.interface }));
  }
  const namespaceSeparator = name.lastIndexOf(":");
  if (namespaceSeparator >= 0) {
    keys.push(name.slice(namespaceSeparator + 1));
  }
  return keys;
}

export function getCodexSkillMentionName(skill: Pick<CodexSkillSummary, "name" | "workspace">): string {
  return qualifySkillName(skill.name, skill.workspace?.prefix);
}

export function getResolvedSkillMentionName(skill: ResolvedSkillMention): string {
  return qualifySkillName(skill.name, skill.workspacePrefix);
}

export function getCodexSkillDisplayName(skill: Pick<CodexSkillSummary, "name" | "interface" | "workspace">): string {
  const displayName = skill.interface?.displayName?.trim() || formatCodexSkillName(skill.name);
  return qualifySkillDisplayName(displayName, skill.workspace?.prefix);
}

export function getResolvedSkillDisplayName(skill: ResolvedSkillMention): string {
  const displayName = skill.displayName?.trim() || formatCodexSkillName(skill.name);
  return qualifySkillDisplayName(displayName, skill.workspacePrefix);
}

export function toResolvedSkillMention(skill: CodexSkillSummary): ResolvedSkillMention {
  const mention: ResolvedSkillMention = {
    name: skill.name,
    path: skill.path,
    pluginId: skill.pluginId,
    dependencies: skill.dependencies,
  };
  const displayName = skill.interface?.displayName?.trim();
  if (displayName) {
    mention.displayName = displayName;
  }
  if (skill.workspace) {
    mention.workspacePrefix = skill.workspace.prefix;
  }
  return mention;
}

export function findCodexSkillTokens(text: string): CodexSkillToken[] {
  const tokens: CodexSkillToken[] = [];

  for (let index = 0; index < text.length; index += 1) {
    if (text[index] !== "$") {
      continue;
    }
    if (index > 0 && !isWhitespace(text[index - 1])) {
      continue;
    }

    let end = index + 1;
    while (end < text.length && !isWhitespace(text[end])) {
      end += 1;
    }

    tokens.push({
      start: index,
      end,
      raw: text.slice(index, end),
      name: text.slice(index + 1, end)
    });

    index = end - 1;
  }

  return tokens;
}

export function findActiveCodexSkillToken(text: string, selectionStart: number, selectionEnd = selectionStart): ActiveCodexSkillToken | undefined {
  if (selectionStart !== selectionEnd) {
    return undefined;
  }

  const token = findCodexSkillTokens(text).find((candidate) => selectionStart > candidate.start && selectionStart <= candidate.end);
  if (!token) {
    return undefined;
  }

  return {
    ...token,
    query: token.name
  };
}

export function replaceActiveCodexSkillToken(text: string, token: CodexSkillToken, skillName: string): {
  value: string;
  selectionStart: number;
  selectionEnd: number;
} {
  const replacement = `$${skillName}`;
  const nextChar = text[token.end];
  const trailingSpace = nextChar && isWhitespace(nextChar) ? "" : " ";
  const value = `${text.slice(0, token.start)}${replacement}${trailingSpace}${text.slice(token.end)}`;
  const caret = token.start + replacement.length + trailingSpace.length;
  return {
    value,
    selectionStart: caret,
    selectionEnd: caret
  };
}

export function resolveExactSkillMentions(text: string, skills: readonly CodexSkillSummary[]): ResolvedSkillMention[] {
  const seen = new Set<string>();
  const resolved: ResolvedSkillMention[] = [];
  for (const { skill } of findResolvedCodexSkillTokens(text, skills)) {
    const key = `${skill.name}\u0000${skill.path}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    resolved.push(toResolvedSkillMention(skill));
  }
  return resolved;
}

export function findResolvedCodexSkillTokens(text: string, skills: readonly CodexSkillSummary[]): ResolvedCodexSkillToken[] {
  const enabledSkillsByName = new Map<string, CodexSkillSummary>();
  for (const skill of skills) {
    const normalizedName = normalizeSkillName(getCodexSkillMentionName(skill));
    if (!skill.enabled || enabledSkillsByName.has(normalizedName)) {
      continue;
    }
    enabledSkillsByName.set(normalizedName, skill);
  }

  return findCodexSkillTokens(text).flatMap((token) => {
    const skill = token.name ? enabledSkillsByName.get(normalizeSkillName(token.name)) : undefined;
    return skill ? [{ ...token, skill }] : [];
  });
}

export function segmentTextWithResolvedSkills(text: string, resolvedSkills: readonly ResolvedSkillMention[]): SkillTranscriptSegment[] {
  if (text.length === 0) {
    return [];
  }

  const skillsByName = new Map(resolvedSkills.map((skill) => [normalizeSkillName(getResolvedSkillMentionName(skill)), skill]));
  const segments: SkillTranscriptSegment[] = [];
  let cursor = 0;

  for (const token of findCodexSkillTokens(text)) {
    const skill = skillsByName.get(normalizeSkillName(token.name));
    if (!skill) {
      continue;
    }
    if (token.start > cursor) {
      segments.push({ type: "text", text: text.slice(cursor, token.start) });
    }
    segments.push({ type: "skill", skill, rawText: token.raw });
    cursor = token.end;
  }

  if (cursor < text.length) {
    segments.push({ type: "text", text: text.slice(cursor) });
  }

  if (segments.length === 0) {
    return [{ type: "text", text }];
  }

  return mergeAdjacentTextSegments(segments);
}

function mergeAdjacentTextSegments(segments: SkillTranscriptSegment[]): SkillTranscriptSegment[] {
  const merged: SkillTranscriptSegment[] = [];
  for (const segment of segments) {
    if (segment.type === "text" && segment.text.length === 0) {
      continue;
    }
    const previous = merged[merged.length - 1];
    if (previous?.type === "text" && segment.type === "text") {
      previous.text += segment.text;
      continue;
    }
    merged.push(segment);
  }
  return merged;
}

function qualifySkillName(name: string, workspacePrefix: string | undefined): string {
  return workspacePrefix ? `${workspacePrefix}:${name}` : name;
}

function qualifySkillDisplayName(displayName: string, workspacePrefix: string | undefined): string {
  return workspacePrefix ? `${workspacePrefix}: ${displayName}` : displayName;
}

function normalizeSkillName(value: string): string {
  return value.trim().toLowerCase();
}

function formatCodexSkillName(value: string): string {
  const words = value.trim().split(/[\s_-]+/).filter(Boolean);
  if (words.length === 0) {
    return value;
  }
  return words.map(formatCodexSkillNameWord).join(" ");
}

function formatCodexSkillNameWord(value: string): string {
  const lower = value.toLowerCase();
  const acronym = SKILL_NAME_ACRONYMS.get(lower);
  if (acronym) {
    return acronym;
  }
  return `${lower.slice(0, 1).toUpperCase()}${lower.slice(1)}`;
}

function isWhitespace(character: string): boolean {
  return /\s/.test(character);
}
