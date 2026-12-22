import { ThreadPortal } from "../../host.js";
import { useThreadHost } from "../../host.js";
import { createContext, isValidElement, useContext, useEffect, useRef, useState, type AnchorHTMLAttributes, type KeyboardEvent, type MouseEvent, type ReactElement, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { validateExternalPreviewUrl } from "../../shared/urlValidation.js";
import { openPreviewExternalLink } from "../filePreview/openExternalLink.js";
import { LinkAnchorContext, useLinkContext, type LinkSource } from "../filePreview/LinkProvider.js";
import { parsePaneLink, parseWebUrl, threadLinkLabel } from "../../shared/linkTargets.js";
import { cn } from "../../lib/utils.js";

export type MarkdownCodeNode = {
  position?: {
    start?: { line?: number };
    end?: { line?: number };
  };
};

export function extractMarkdownText(node: ReactNode): string {
  if (typeof node === "string") {
    return node;
  }
  if (typeof node === "number") {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map((child) => extractMarkdownText(child)).join("");
  }
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractMarkdownText(node.props.children);
  }
  return "";
}

export function getStandalonePreviewUrl(text: string): string | undefined {
  const trimmed = text.trim();
  if (!trimmed || /\s/.test(trimmed)) {
    return undefined;
  }
  const result = validateExternalPreviewUrl(trimmed);
  return result.ok ? result.normalizedUrl : undefined;
}

export function isInlineMarkdownCode(node: MarkdownCodeNode | undefined): boolean {
  const startLine = node?.position?.start?.line;
  const endLine = node?.position?.end?.line;
  return typeof startLine === "number" && startLine === endLine;
}

type MarkdownExternalLinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & {
  href?: string;
  children?: ReactNode;
};

export const DocumentLinkContext = createContext<((href: string) => boolean) | undefined>(undefined);

export function MarkdownLink({
  href = "",
  children,
  className,
  ...props
}: MarkdownExternalLinkProps): ReactElement {
  const portal = useContext(ThreadPortal);
  const isDocument = useContext(DocumentLinkContext)?.(href);
  const parsed = parsePaneLink(href);
  const host = useThreadHost();
  const links = useLinkContext();
  const thread = parsed.ok && parsed.value.kind === "thread"
    ? threadLinkLabel(extractMarkdownText(children), links?.threadTitle(parsed.value.target), parsed.value.target) : undefined;
  const anchorId = useContext(LinkAnchorContext);
  const [error, setError] = useState<string>();
  const [menu, setMenu] = useState<{ x: number; y: number }>();
  const menuRef = useRef<HTMLDivElement>(null);
  const source = (element: HTMLElement): LinkSource => {
    const origin = element.closest<HTMLElement>("[data-link-source]");
    return { source: origin?.dataset.linkSource === "file" ? "file" : "chat",
      sourceFileId: origin?.dataset.sourceFileId,
      document: element.closest<HTMLElement>("[data-link-document]") ?? undefined, anchorId };
  };
  useEffect(() => {
    if (!menu) return;
    menuRef.current?.querySelector("button")?.focus();
    const close = (event: Event) => { if (!menuRef.current?.contains(event.target as Node)) setMenu(undefined); };
    const key = (event: globalThis.KeyboardEvent) => { if (event.key === "Escape") setMenu(undefined); };
    document.addEventListener("pointerdown", close); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", key); };
  }, [menu]);
  const openExternal = async () => {
    const result = await openPreviewExternalLink(host, href);
    if (!result.ok) setError("This link could not be opened.");
  };
  const activate = (event: MouseEvent<HTMLAnchorElement> | KeyboardEvent<HTMLAnchorElement>): void => {
    event.preventDefault();
    if (links) void links.openLink(href, source(event.currentTarget));
    else void openExternal();
  };

  return (
    <>{thread?.before}<a
      {...props}
      className={thread || isDocument ? cn("thread-link-chip", className) : className}
      aria-label={thread ? `Open thread ${thread.label}` : props["aria-label"]}
      title={thread ? "Open thread" : isDocument ? "Open document" : props.title}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={activate}
      onAuxClick={(event) => { if (event.button === 1) activate(event); }}
      onContextMenu={(event) => {
        event.preventDefault(); event.stopPropagation();
        setMenu({ x: Math.min(event.clientX, window.innerWidth - 220), y: Math.min(event.clientY, window.innerHeight - 90) });
      }}
      onKeyDown={(event) => {
        if (event.key === " ") {
          activate(event);
        }
      }}
    >
      {thread ? thread.label : children}
    </a>{thread?.after}
    {error ? <span className="inline-link-error" role="alert"> {error}</span> : null}
    {menu ? createPortal(<div ref={menuRef} className="pane-link-menu" role="menu" style={{ left: menu.x, top: menu.y }}>
      <button type="button" role="menuitem" onClick={() => {
        void host.copyText(href).catch(() => setError("The link could not be copied.")); setMenu(undefined);
      }}>Copy link</button>
      {!isDocument && parseWebUrl(href).ok ? <button type="button" role="menuitem" onClick={() => { void openExternal(); setMenu(undefined); }}>Open in default browser</button> : null}
    </div>, portal ?? document.body) : null}</>
  );
}
