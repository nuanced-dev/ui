export interface MentionDocument {
  id: string;
  title: string;
  project: string;
  repoId: string;
  relativePath: string;
  url: string;
  urlKeys: string[];
  updatedAt: string;
}

export function documentUrlKey(value: string): string | undefined {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
    const pathname = url.pathname.replace(/\/+$/, "").toLowerCase();
    return `${url.origin.toLowerCase()}${decodeURIComponent(pathname)}`;
  } catch {
    return undefined;
  }
}

export function documentReferenceKey(value: string): string | undefined {
  const key = documentUrlKey(value);
  if (!key) return undefined;
  const { origin, pathname } = new URL(key);
  const segments = pathname.split("/").filter(Boolean);
  return segments.length === 3 ? `${origin}/*/${segments[1]}/${segments[2]}` : key;
}

export function documentMentionMarkdown(document: Pick<MentionDocument, "title" | "url">): string {
  const title = document.title.trim().replace(/\s+/g, " ").replace(/[\\[\]]/g, (character) => `\\${character}`) || "Untitled";
  return `[${title}](${document.url.replace(/\(/g, "%28").replace(/\)/g, "%29").replace(/\s/g, "%20")})`;
}
