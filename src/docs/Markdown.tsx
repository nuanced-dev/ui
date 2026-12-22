import { memo, useMemo, type ReactNode } from "react";
import ReactMarkdown, { type Components, type Options } from "react-markdown";
import remarkGfm from "remark-gfm";
import type { CommentMessage, Person } from "../shared/types.js";
import { HOME_TAG, remarkMentions } from "./markdownMentions.js";
import { useDocumentLinkLabel, useLinkFollowing, useReferencedDocument } from "./documentMentions.js";
import { Icon } from "./icons.js";

export function isWebUrl(href: string | undefined): href is string {
  if (!href) return false;
  try {
    const url = new URL(href);
    return (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password;
  } catch {
    return false;
  }
}

type LinkProps = { href?: string; children?: ReactNode };

const linkText = ({ href, children }: LinkProps) => <span className="md-link" title={href}>{children}</span>;

const WebLink = (props: LinkProps) => {
  const { href, children } = props;
  const referenced = useReferencedDocument(href);
  const following = useLinkFollowing();
  const shown = useDocumentLinkLabel(href, typeof children === "string" ? children : undefined) ?? children;
  if (referenced) {
    const { document, open } = referenced;
    return (
      <a
        href={href}
        className="md-doc-mention"
        title={`Open ${document.title} · ${document.project}`}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          open(document);
        }}
      >
        <Icon name="doc" />
        {shown}
      </a>
    );
  }
  if (!isWebUrl(href) || !following) return linkText(props);
  return (
    <a
      href={href}
      title={href}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        void following.follow(href, "comment").catch(() => undefined);
      }}
    >
      {shown}
    </a>
  );
};

const image: Components["img"] = ({ alt }) => <span className="md-image">[{alt || "image"}]</span>;

export type MarkdownLinks = "open" | "text";

const componentsFor: Record<MarkdownLinks, Components> = {
  open: { a: WebLink, img: image },
  text: { a: linkText, img: image },
};

const plugins = [remarkGfm];

export const Markdown = memo(function Markdown({ children, className = "markdown", links = "open", mentions }: { children: string; className?: string; links?: MarkdownLinks; mentions?: Person[] }) {
  const remarkPlugins = useMemo<Options["remarkPlugins"]>(() => mentions?.length ? [...plugins, [remarkMentions, { people: mentions }]] : plugins, [mentions]);
  return (
    <div className={className}>
      <ReactMarkdown remarkPlugins={remarkPlugins} components={componentsFor[links]}>
        {children}
      </ReactMarkdown>
    </div>
  );
});

export function MessageText({ message }: { message: Pick<CommentMessage, "text" | "mentions"> }) {
  const mentions = useMemo(() => [HOME_TAG, ...(message.mentions ?? [])], [message.mentions]);
  return <Markdown className="markdown sg-message-text is-markdown" mentions={mentions}>{message.text}</Markdown>;
}
