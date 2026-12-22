import { Facet } from "@codemirror/state";
import type { LinkSurface } from "../shared/documentLinks.js";
import type { MentionDocument } from "../shared/documentMentions.js";

export interface LinkSupport {
  origin?: string;
  follow(url: string, surface: LinkSurface): void;
  mentionables?(): { documents: MentionDocument[]; currentRepoId?: string };
}

export const linkSupport = Facet.define<LinkSupport | undefined, LinkSupport | undefined>({ combine: (values) => values.find(Boolean) });
