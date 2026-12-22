import type { Person } from "./types.js";

export interface MentionCandidate extends Person {
  githubLogin?: string;
  avatarUrl?: string;
  agent?: true;
}

export const DOCS_MENTION_ID = "agent:nuanced";

export const DOCS: MentionCandidate = { id: DOCS_MENTION_ID, name: "Nuanced", agent: true };

export function isDocs(person: Pick<Person, "id">): boolean {
  return person.id === DOCS_MENTION_ID;
}

const MENTION_EDGE = /[\s([{"'“‘]/;

export function mentionToken(person: Pick<Person, "name">): string {
  return `@${person.name.trim()}`;
}

function mentionAt(text: string, at: number, token: string): boolean {
  const before = at === 0 ? " " : text[at - 1]!;
  const after = text[at + token.length];
  return MENTION_EDGE.test(before) && (after === undefined || !/[\p{L}\p{N}_]/u.test(after));
}

export function mentionedIn(text: string, people: Person[]): Person[] {
  const kept: Person[] = [];
  for (const person of people) {
    if (kept.some((known) => known.id === person.id)) continue;
    const token = mentionToken(person);
    let at = text.indexOf(token);
    while (at >= 0) {
      if (mentionAt(text, at, token)) {
        kept.push({ id: person.id, name: person.name });
        break;
      }
      at = text.indexOf(token, at + 1);
    }
  }
  return kept;
}

export interface MentionRange { from: number; to: number; person: Person }

export function mentionRanges(text: string, people: Person[]): MentionRange[] {
  const ranges: MentionRange[] = [];
  const tokens = people.map((person) => ({ person, token: mentionToken(person) })).filter(({ token }) => token.length > 1).sort((left, right) => right.token.length - left.token.length);
  for (const { person, token } of tokens) {
    for (let at = text.indexOf(token); at >= 0; at = text.indexOf(token, at + 1)) {
      const to = at + token.length;
      if (mentionAt(text, at, token) && !ranges.some((range) => at < range.to && to > range.from)) ranges.push({ from: at, to, person });
    }
  }
  return ranges.sort((left, right) => left.from - right.from);
}

export function mentionQuery(text: string, caret: number): { from: number; query: string } | undefined {
  const before = text.slice(0, caret);
  const at = before.lastIndexOf("@");
  if (at < 0) return undefined;
  if (at > 0 && !MENTION_EDGE.test(before[at - 1]!)) return undefined;
  const query = before.slice(at + 1);
  if (query.length > 40 || /[\n@]/.test(query) || /^\s|\s$/.test(query)) return undefined;
  return { from: at, query };
}

function matchRank(name: string, login: string, wanted: string, words = /\s+/): number {
  if (!wanted) return 2;
  if (name.startsWith(wanted) || login.startsWith(wanted)) return 0;
  if (name.split(words).some((part) => part.startsWith(wanted))) return 1;
  return name.includes(wanted) || login.includes(wanted) ? 2 : -1;
}

export function matchingPeople<T extends MentionCandidate>(people: T[], query: string): T[] {
  const wanted = query.trim().toLowerCase();
  const scored = people.flatMap((person) => {
    const rank = matchRank(person.name.toLowerCase(), person.githubLogin?.toLowerCase() ?? "", wanted);
    return rank < 0 ? [] : [{ person, rank }];
  });
  return scored.sort((left, right) => left.rank - right.rank || left.person.name.localeCompare(right.person.name)).map(({ person }) => person);
}

export function matchingDocuments<T extends { title: string; repoId: string; updatedAt: string }>(documents: T[], query: string, currentRepoId?: string): T[] {
  const wanted = query.trim().toLowerCase();
  const scored = documents.flatMap((document) => {
    const rank = matchRank(document.title.toLowerCase(), "", wanted, /[\s\-_/.]+/);
    return rank < 0 ? [] : [{ document, rank, here: document.repoId === currentRepoId ? 0 : 1 }];
  });
  return scored.sort((left, right) => left.rank - right.rank || left.here - right.here || right.document.updatedAt.localeCompare(left.document.updatedAt)).map(({ document }) => document);
}
