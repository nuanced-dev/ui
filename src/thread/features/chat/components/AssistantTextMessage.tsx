import { useThreadHost, useComposerOptions } from "../../../host.js";
import { createContext, memo, useContext, useEffect, useState, type ReactElement, type ReactNode } from "react";
import type { ChatMessage, TextChatMessage } from "../../../shared/models.js";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { extractMarkdownText, getStandalonePreviewUrl, isInlineMarkdownCode, MarkdownLink, type MarkdownCodeNode } from "../../markdown/markdownLinkRendering.js";
import { markdownUrlTransform } from "../../markdown/markdownHeadings.js";
import { splitMarkdownBlocks } from "../../markdown/markdownBlocks.js";
import { cn } from "../../../lib/utils.js";
import { Button } from "../../../components/ui/button.js";
import { AlertCircleIcon, CheckIcon, CopyIcon } from "../../../components/ui/icons.js";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../../components/ui/tooltip.js";
import { VisualizationCard } from "./VisualizationCard.js";
import { MermaidDiagramBlock } from "./MermaidDiagramBlock.js";
import { WovenMediaContext } from "../media/wovenMedia.js";
import { remarkVisualizationMarkers, VISUALIZATION_SLOT_ID, VISUALIZATION_SLOT_TAG } from "../media/visualizationMarkers.js";
import { stripVisualizationMarkers } from "../../../../models/thread/visualizations.js";

const assistantRemarkPlugins = [remarkGfm, remarkVisualizationMarkers];
type HastPoint = { offset?: number };
type HastNode = {
  type: string;
  tagName?: string;
  value?: string;
  properties?: { href?: unknown; src?: unknown; className?: unknown };
  position?: { start?: HastPoint; end?: HastPoint };
  children?: HastNode[];
};
export type CopyState = "idle" | "copied" | "error";

export function useClipboardCopy(copyText: string): {
  copyState: CopyState;
  handleCopy: () => void;
} {
  const host = useThreadHost();
  const [copyState, setCopyState] = useState<CopyState>("idle");

  useEffect(() => {
    if (copyState !== "copied") {
      return;
    }
    const timeoutId = window.setTimeout(() => {
      setCopyState("idle");
    }, 1500);
    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [copyState]);

  const handleCopy = (): void => {
    void host.copyText(copyText)
      .then(() => {
        setCopyState("copied");
      })
      .catch(() => {
        setCopyState("error");
      });
  };

  return { copyState, handleCopy };
}

function getMessageCopyLabel(copyState: CopyState): string {
  if (copyState === "copied") {
    return "Copied";
  }
  if (copyState === "error") {
    return "Retry copy";
  }
  return "Copy message";
}

export function MessageCopyButton({
  copyState,
  onCopy
}: {
  copyState: CopyState;
  onCopy: () => void;
}): ReactElement {
  const label = getMessageCopyLabel(copyState);
  const Icon = copyState === "copied" ? CheckIcon : copyState === "error" ? AlertCircleIcon : CopyIcon;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="icon"
          size="icon"
          className="message-copy-button"
          data-copy-state={copyState === "idle" ? undefined : copyState}
          onClick={onCopy}
          aria-label={label}
        >
          <Icon />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  );
}

type MarkdownSource = { markdown: string; streaming: boolean };
const MarkdownSourceContext = createContext<MarkdownSource>({ markdown: "", streaming: false });
const FENCE_MARKER = /^ {0,3}(`{3,}|~{3,})/;

function isMermaidFence(node: HastNode | undefined): boolean {
  const code = node?.children?.find((child) => child.tagName === "code");
  const className = code?.properties?.className;
  return Array.isArray(className) && className.includes("language-mermaid");
}

function isFenceClosed(markdown: string, node: HastNode | undefined): boolean {
  const start = node?.position?.start?.offset;
  const end = node?.position?.end?.offset;
  if (start === undefined || end === undefined) return false;
  const lines = markdown.slice(start, end).replace(/\r/g, "").trimEnd().split("\n");
  const opening = FENCE_MARKER.exec(lines[0])?.[1];
  const closing = lines.length > 1 ? lines[lines.length - 1].trim() : "";
  return opening !== undefined && closing[0] === opening[0] && closing.length >= opening.length && /^(`+|~+)$/.test(closing);
}

function AssistantMarkdownPre({ node, children }: { node?: HastNode; children?: ReactNode }): ReactElement {
  const { markdown, streaming } = useContext(MarkdownSourceContext);
  const codeText = extractMarkdownText(children);
  const { diagrams } = useComposerOptions();
  if (diagrams && isMermaidFence(node) && (!streaming || isFenceClosed(markdown, node))) {
    return <MermaidDiagramBlock source={codeText.replace(/\n$/, "")} />;
  }
  return <AssistantCodeBlock codeText={codeText}>{children}</AssistantCodeBlock>;
}

function AssistantCodeBlock({ codeText, children }: { codeText: string; children?: ReactNode }): ReactElement {
  const { copyState, handleCopy } = useClipboardCopy(codeText);
  const standaloneUrl = getStandalonePreviewUrl(codeText);
  if (standaloneUrl) {
    return (
      <p>
        <MarkdownLink href={standaloneUrl}>{standaloneUrl}</MarkdownLink>
      </p>
    );
  }

  return (
    <div className="assistant-code-block" data-copy-state={copyState === "idle" ? undefined : copyState}>
      <Button
        type="button"
        variant="ghost"
        size="compact"
        className="assistant-code-block-copy"
        onClick={handleCopy}
      >
        {copyState === "copied" ? "Copied" : copyState === "error" ? "Retry copy" : "Copy"}
      </Button>
      <pre>{children}</pre>
    </div>
  );
}

export const ShownFileLinksContext = createContext<ReadonlySet<string>>(new Set());

function soleLinkHref(node: HastNode | undefined): string | undefined {
  const children = (node?.children ?? []).filter((child) => !(child.type === "text" && !child.value?.trim()) && child.tagName !== "br");
  if (children.length !== 1) return undefined;
  const [child] = children;
  if (child.tagName === "a") return typeof child.properties?.href === "string" ? child.properties.href : undefined;
  return child.tagName === "strong" || child.tagName === "em" ? soleLinkHref(child) : undefined;
}

function linkHrefs(node: HastNode | undefined, found: string[] = []): string[] {
  for (const child of node?.children ?? []) {
    const href = child.tagName === "a" ? child.properties?.href : child.tagName === "img" ? child.properties?.src : undefined;
    if (typeof href === "string") found.push(href);
    else linkHrefs(child, found);
  }
  return found;
}

function AssistantParagraph({ node, children }: { node?: HastNode; children?: ReactNode }): ReactElement | null {
  const shown = useContext(ShownFileLinksContext);
  const woven = useContext(WovenMediaContext);
  const href = shown.size || woven.files.size ? soleLinkHref(node) : undefined;
  const replaced = href === undefined ? undefined : woven.files.get(href);
  if (replaced?.placement === "replace") return <>{replaced.node}</>;
  const after = woven.files.size ? linkHrefs(node).flatMap((link) => {
    const file = woven.files.get(link);
    return file?.placement === "after" ? [file.node] : [];
  }) : [];
  const paragraph = href !== undefined && shown.has(href) ? null : <p>{children}</p>;
  return after.length ? <>{paragraph}{after}</> : paragraph;
}

function VisualizationSlot(props: Record<string, unknown>): ReactElement | null {
  const woven = useContext(WovenMediaContext);
  const id = props[VISUALIZATION_SLOT_ID];
  return typeof id === "string" ? <>{woven.visualizations.get(id) ?? null}</> : null;
}

const assistantMarkdownComponents = {
  p: AssistantParagraph,
  a: ({ href = "", children, ...props }: { href?: string; children?: ReactNode }) => (
    <MarkdownLink {...props} href={href}>{children}</MarkdownLink>
  ),
  code: ({ children, className, node }: { children?: ReactNode; className?: string; node?: MarkdownCodeNode }) => {
    const standaloneUrl = isInlineMarkdownCode(node) ? getStandalonePreviewUrl(extractMarkdownText(children)) : undefined;
    if (standaloneUrl) {
      return <MarkdownLink href={standaloneUrl}>{standaloneUrl}</MarkdownLink>;
    }
    return <code className={className}>{children}</code>;
  },
  img: ({ src = "", alt = "" }: { src?: string; alt?: string }) => (
    <MarkdownLink href={src}>{alt || "Image"}</MarkdownLink>
  ),
  input: ({ type, checked, ...props }: { type?: string; checked?: boolean }) => {
    if (type === "checkbox") {
      return <input {...props} type="checkbox" checked={Boolean(checked)} disabled readOnly />;
    }
    return null;
  },
  pre: AssistantMarkdownPre,
  [VISUALIZATION_SLOT_TAG]: VisualizationSlot,
};

const AssistantMessageContent = memo(function AssistantMessageContent({
  content,
  isStreaming
}: {
  content: string;
  isStreaming: boolean;
}): ReactElement {
  const woven = useContext(WovenMediaContext);
  return (
    <div className="assistant-document-body w-full pr-7">
      <div className="assistant-markdown">
        {isStreaming
          ? splitMarkdownBlocks(content).map((block, index) => <AssistantMarkdownBlock key={index} markdown={block} streaming />)
          : <AssistantMarkdownBlock markdown={content} />}
        {woven.tail}
      </div>
    </div>
  );
});

export const AssistantMarkdownBlock = memo(function AssistantMarkdownBlock({ markdown, streaming = false }: { markdown: string; streaming?: boolean }): ReactElement {
  return (
    <MarkdownSourceContext.Provider value={{ markdown, streaming }}>
      <ReactMarkdown
        remarkPlugins={assistantRemarkPlugins}
        components={assistantMarkdownComponents}
        urlTransform={(url, key) => markdownUrlTransform(url, key === "src" ? "href" : key)}
      >
        {markdown}
      </ReactMarkdown>
    </MarkdownSourceContext.Provider>
  );
});

export function isAssistantTextMessage(message: ChatMessage): message is TextChatMessage {
  return message.role === "assistant" && message.kind === "text";
}

export function AssistantTextMessage({
  message,
  canCopyMessage
}: {
  message: TextChatMessage;
  canCopyMessage: boolean;
}): ReactElement {
  const { renderArtifact } = useComposerOptions();
  const visibleText = stripVisualizationMarkers(message.content);
  const copyText = canCopyMessage && message.isStreaming !== true && visibleText.trim() ? visibleText : "";
  const hasCopyAction = copyText.length > 0;
  const { copyState, handleCopy } = useClipboardCopy(copyText);

  if (message.visualization) {
    return <VisualizationCard key={message.visualization.id} visualization={message.visualization} />;
  }

  return (
    <div className="chat-message chat-message-assistant" data-anchor-id={message.id}>
      {message.participant?.trim() && <bdi className="message-participant">{message.participant}</bdi>}
      <div
        className={cn("assistant-document w-full", hasCopyAction && "chat-message-copy-host")}
        data-copy-state={hasCopyAction && copyState !== "idle" ? copyState : undefined}
      >
        <AssistantMessageContent content={message.content} isStreaming={message.isStreaming === true} />
        {renderArtifact?.(message)}
        {hasCopyAction ? (
          <MessageCopyButton copyState={copyState} onCopy={handleCopy} />
        ) : null}
      </div>
    </div>
  );
}
