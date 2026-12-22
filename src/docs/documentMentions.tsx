import { createContext, useContext, useMemo, useRef, type ReactNode } from "react";
import { documentPathLabel, documentUrlPath, type LinkSurface } from "../shared/documentLinks.js";
import { documentReferenceKey, documentUrlKey, type MentionDocument } from "../shared/documentMentions.js";

interface DocumentMentions {
  documents: MentionDocument[];
  currentRepoId?: string;
  byUrl: Map<string, MentionDocument>;
  open?: (document: MentionDocument) => void;
  follow?: (url: string, surface: LinkSurface) => Promise<void>;
  origin?: string;
}

const DocumentMentionsContext = createContext<DocumentMentions>({ documents: [], byUrl: new Map() });

export function DocumentMentionsProvider({ currentRepoId, open, follow, documents, origin, children }: {
  currentRepoId?: string;
  open?: (document: MentionDocument) => void;
  follow: (url: string, surface: LinkSurface) => Promise<void>;
  documents: MentionDocument[];
  origin?: string;
  children: ReactNode;
}) {
  const value = useMemo<DocumentMentions>(() => {
    const byUrl = new Map<string, MentionDocument>();
    const ordered = [...documents].sort((left, right) => Number(left.repoId === currentRepoId) - Number(right.repoId === currentRepoId));
    for (const document of ordered) for (const url of document.urlKeys) {
      const key = documentReferenceKey(url);
      if (key) byUrl.set(key, document);
    }
    return { documents, currentRepoId, byUrl, open, follow, origin };
  }, [documents, currentRepoId, open, follow, origin]);
  return <DocumentMentionsContext.Provider value={value}>{children}</DocumentMentionsContext.Provider>;
}

export function useDocumentMentions(): DocumentMentions {
  return useContext(DocumentMentionsContext);
}

export function useReferencedDocument(href: string | undefined): { document: MentionDocument; open: (document: MentionDocument) => void } | undefined {
  const { byUrl, open } = useDocumentMentions();
  const key = href ? documentReferenceKey(href) : undefined;
  const document = key ? byUrl.get(key) : undefined;
  return document && open ? { document, open } : undefined;
}

export interface LinkFollowing {
  origin?: string;
  follow(url: string, surface: LinkSurface): Promise<void>;
  mentionables(): { documents: MentionDocument[]; currentRepoId?: string };
}

export function useLinkFollowing(): LinkFollowing | undefined {
  const mentions = useDocumentMentions();
  const latest = useRef(mentions);
  latest.current = mentions;
  return useMemo(() => mentions.follow ? {
    origin: mentions.origin,
    mentionables: () => ({ documents: latest.current.documents, currentRepoId: latest.current.currentRepoId }),
    follow: async (url, surface) => {
      const { byUrl, open, follow } = latest.current;
      const key = documentReferenceKey(url);
      const known = key ? byUrl.get(key) : undefined;
      if (known && open) open(known);
      else await follow?.(url, surface);
    },
  } : undefined, [mentions.follow, mentions.origin]);
}

export function useDocumentLinkLabel(href: string | undefined, text: string | undefined): string | undefined {
  const { follow, origin } = useDocumentMentions();
  if (!follow || !href || text === undefined || documentUrlKey(text) !== documentUrlKey(href)) return undefined;
  const path = documentUrlPath(href, origin);
  return path ? documentPathLabel(path) : undefined;
}
