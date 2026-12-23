import { CommandButton } from "../../../../detent/ui/CommandButton.js";
import { findFinalAssistantMessageIds, findCompletedAssistantMessageIds, groupMessages } from "../../../../models/chatPresentation.js";
import { chatMessagesForPresentation } from "../../../../models/activityPresentation.js";
import { Fragment, memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { flushSync } from "react-dom";
import type { CodexImageInput } from "../../../../models/codexImages.js";
import type {
  ChatMessage,
  TextChatMessage,
  UserInputResponseChatMessage
} from "../../../shared/models.js";
import { getResolvedSkillDisplayName, segmentTextWithResolvedSkills } from "../../../../models/codexSkills.js";
import { MarkdownLink } from "../../markdown/markdownLinkRendering.js";
import { FilePreviewCard } from "../../filePreview/FilePreviewCard.js";
import { LinkAnchorContext, useFilePreviews, useLinkContext, type FilePreviewCardState } from "../../filePreview/LinkProvider.js";
import { ArtifactLinkIndex, isMediaPath } from "../../filePreview/artifactLinks.js";
import { noWovenMedia, placeVisualizations, WovenMediaContext, type WovenFile, type WovenMedia } from "../media/wovenMedia.js";
import { VisualizationCard } from "./VisualizationCard.js";
import { cn } from "../../../lib/utils.js";
import { TooltipProvider } from "../../../components/ui/tooltip.js";
import { ChatFileChip } from "./ChatFileChip.js";
import { ImageLightbox } from "./ImageLightbox.js";
import { SpecPassageCard } from "./SpecPassageCard.js";
import { buildUserMessageCopyText } from "../userMessageCopyText.js";
import {
  AssistantMarkdownBlock,
  AssistantTextMessage,
  isAssistantTextMessage,
  MessageCopyButton,
  ShownFileLinksContext,
  useClipboardCopy
} from "./AssistantTextMessage.js";
import { ActivityRunMessages, findLatestAnimatedActivityId } from "./ChatActivityMessages.js";

type ChatMessageListProps = {
  messages: ChatMessage[];
  latestFirst?: boolean;
  revealEarlierMessages?: (reveal: () => void) => void;
  activeRequestId?: string;
  isStreaming?: boolean;
};

function isUserInputResponseMessage(message: ChatMessage): message is UserInputResponseChatMessage {
  return message.kind === "user_input_response";
}

function UserInputResponseMessage({ message }: { message: UserInputResponseChatMessage }): ReactElement {
  return (
    <div className="chat-message chat-message-user-input-response user-input-response-card" data-anchor-id={message.id}>
      <div className="user-input-response-label">
        User input
      </div>
      <div className="message-content overflow-x-auto">
        <div className="whitespace-pre-wrap break-words">{message.content}</div>
      </div>
    </div>
  );
}

function UserMessageImageAttachments({
  message,
  onOpenImage
}: {
  message: TextChatMessage;
  onOpenImage: (image: CodexImageInput) => void;
}): ReactElement | null {
  if (!message.images || message.images.length === 0) {
    return null;
  }

  return (
    <div className="user-message-image-attachments">
      {message.images.map((image, index) => (
        <CommandButton variant="embedded"
          key={`${image.name}-${index}`}
          className="user-message-image-thumbnail"
          onClick={() => onOpenImage(image)}
          aria-label={`Open ${image.name}`}
        >
          <img src={image.dataUrl} alt={`Attached image: ${image.name}`} />
        </CommandButton>
      ))}
    </div>
  );
}

function UserMessageFileAttachments({ message }: { message: TextChatMessage }): ReactElement | null {
  if (!message.files || message.files.length === 0) {
    return null;
  }

  return (
    <div className="user-message-file-attachments">
      {message.files.map((file, index) => (
        <ChatFileChip key={`${file.path}-${index}`} file={file} />
      ))}
    </div>
  );
}

function UserMessageLinearTickets({ message }: { message: TextChatMessage }): ReactElement | null {
  if (!message.linearTickets || message.linearTickets.length === 0) {
    return null;
  }

  return (
    <div className={cn("flex flex-wrap gap-2", message.content.trim() ? "mt-2" : "")}>
      {message.linearTickets.map((ticket, index) => (
        <MarkdownLink
          key={`${ticket.id}:${index}`}
          href={ticket.url}
          target="_blank"
          rel="noreferrer noopener"
          className="user-linear-chip-shell"
        >
          <span className="user-linear-chip-key">{ticket.identifier}</span>
          <span className="user-linear-chip-title">{ticket.title}</span>
        </MarkdownLink>
      ))}
    </div>
  );
}

function UserMessageSpecPassages({ message }: { message: TextChatMessage }): ReactElement | null {
  if (!message.specPassages || message.specPassages.length === 0) {
    return null;
  }
  return (
    <div className="user-spec-passage-attachments">
      {message.specPassages.map((passage) => (
        <SpecPassageCard key={passage.id} passage={passage} />
      ))}
    </div>
  );
}

function UserMessageSpecTourComments({ message }: { message: TextChatMessage }): ReactElement | null {
  if (!message.specTourComments || message.specTourComments.length === 0) {
    return null;
  }

  return (
    <div className="user-spec-tour-attachments">
      {message.specTourComments.map((comment) => (
        <div key={comment.id} className="user-spec-tour-attachment">
          <div className="user-spec-tour-attachment-title">
            <span>{comment.stopTitle}</span>
            {comment.targetStartLine && comment.targetEndLine ? (
              <span>{`L${comment.targetStartLine}-L${comment.targetEndLine}`}</span>
            ) : null}
          </div>
          {comment.targetQuote ? (
            <blockquote className="user-spec-tour-attachment-quote">{comment.targetQuote}</blockquote>
          ) : null}
          <p className="user-spec-tour-attachment-body">{comment.body}</p>
        </div>
      ))}
    </div>
  );
}

function UserMessageTextContent({ message }: { message: TextChatMessage }): ReactElement | null {
  if (!message.content.trim()) {
    return null;
  }

  if (message.sentByHome || message.sentByThread) {
    return (
      <div className="assistant-markdown break-words">
        <AssistantMarkdownBlock markdown={message.content} />
      </div>
    );
  }

  const segments = segmentTextWithResolvedSkills(message.content, message.skills ?? []);
  if (segments.length === 0) {
    return null;
  }

  return (
    <div className="whitespace-pre-wrap break-words">
      {segments.map((segment, index) => {
        if (segment.type === "text") {
          return <span key={`text-${index}`}>{segment.text}</span>;
        }

        return (
          <span key={`skill-${segment.skill.path}-${index}`} className="user-skill-chip-shell">
            <span className="user-skill-chip" title={segment.rawText}>
              {getResolvedSkillDisplayName(segment.skill)}
            </span>
          </span>
        );
      })}
    </div>
  );
}

function UserTextMessage({
  message,
  onOpenImage
}: {
  message: TextChatMessage;
  onOpenImage: (image: CodexImageInput) => void;
}): ReactElement {
  const copyText = buildUserMessageCopyText(message);
  const hasCopyAction = copyText.length > 0;
  const { copyState, handleCopy } = useClipboardCopy(copyText);
  const incoming = message.isSelf === false;
  const messageBubble = (
    <div className="chat-message chat-message-user" data-incoming={incoming || undefined} data-anchor-id={hasCopyAction ? undefined : message.id}>
      {message.participant?.trim() && <bdi className="message-participant">{message.participant}</bdi>}
      <div className="message-content overflow-x-auto">
        <UserMessageTextContent message={message} />
        <UserMessageSpecPassages message={message} />
        <UserMessageLinearTickets message={message} />
        <UserMessageSpecTourComments message={message} />
        <UserMessageImageAttachments message={message} onOpenImage={onOpenImage} />
        <UserMessageFileAttachments message={message} />
      </div>
    </div>
  );

  if (!hasCopyAction) {
    return messageBubble;
  }

  return (
    <div
      className="chat-message chat-message-user-copy-host chat-message-copy-host"
      data-incoming={incoming || undefined}
      data-anchor-id={message.id}
      data-copy-state={copyState !== "idle" ? copyState : undefined}
    >
      {messageBubble}
      <MessageCopyButton copyState={copyState} onCopy={handleCopy} />
    </div>
  );
}

const ChatMessageItem = memo(function ChatMessageItem({
  message,
  canCopyMessage,
  onOpenImage
}: {
  message: TextChatMessage | UserInputResponseChatMessage;
  canCopyMessage: boolean;
  onOpenImage: (image: CodexImageInput) => void;
}): ReactElement {
  if (isUserInputResponseMessage(message)) {
    return <UserInputResponseMessage message={message} />;
  }

  return message.role === "assistant" ? (
    <AssistantTextMessage message={message} canCopyMessage={canCopyMessage} />
  ) : (
    <UserTextMessage message={message} onOpenImage={onOpenImage} />
  );
});

export const ChatMessageList = memo(function ChatMessageList(props: ChatMessageListProps): ReactElement {
  return <ChatMessageHistory key={props.messages[0]?.id ?? "empty"} {...props} />;
});

function ChatMessageHistory({
  messages: storedMessages,
  activeRequestId,
  isStreaming = false,
  latestFirst = false,
  revealEarlierMessages = revealImmediately
}: ChatMessageListProps): ReactElement {
  const [selectedImage, setSelectedImage] = useState<CodexImageInput | undefined>();
  const { animatedActivityId, finalIds, groups, groupIds, copyableAssistantMessageIds } = useMemo(
    () => presentHistory(storedMessages, activeRequestId, isStreaming),
    [storedMessages, activeRequestId, isStreaming]
  );
  const [earlierGroupsPending, setEarlierGroupsPending] = useState(
    () => latestFirst ? Math.max(0, groups.length - LATEST_GROUPS_SHOWN_FIRST) : 0
  );
  useEffect(() => {
    if (earlierGroupsPending === 0) return;
    return whenIdle(() => revealEarlierMessages(() => flushSync(() => {
      setEarlierGroupsPending((pending) => Math.max(0, pending - EARLIER_GROUPS_PER_STEP));
    })));
  }, [earlierGroupsPending, revealEarlierMessages]);
  const links = useLinkContext();
  const previews = useFilePreviews();
  const lastMessageId = groupIds.at(-1)?.at(-1);
  useLayoutEffect(() => {
    if (links) links.latestAnchor.current = lastMessageId;
  }, [links, lastMessageId]);
  const linkIndex = useRef<ArtifactLinkIndex | null>(null);
  linkIndex.current ??= new ArtifactLinkIndex();
  const index = linkIndex.current;
  const cards = previews?.cards;
  const suppressed = previews ? previews.suppressed : undefined;
  const { cardsByGroup, trailingCards, shownLinks, wovenCards } = useMemo(
    () => placeFileCards(groups, groupIds, cards ?? [], suppressed, index),
    [groups, groupIds, cards, suppressed, index]
  );
  const stableShownLinks = useStableSets(shownLinks);
  const visualizations = useMemo(() => placeVisualizations(groups, finalIds), [groups, finalIds]);
  const wovenMediaFor = (index: number): WovenMedia => {
    const atMarker = visualizations.atMarker.get(index);
    const atTail = visualizations.atTail.get(index);
    const files = wovenCards.get(groupIds[index][0]);
    if (!atMarker && !atTail && !files) return noWovenMedia;
    return {
      visualizations: new Map(atMarker?.map((visualization) => [visualization.id, <VisualizationCard key={visualization.id} visualization={visualization} embedded />])),
      tail: atTail?.map((visualization) => <VisualizationCard key={visualization.id} visualization={visualization} embedded />) ?? null,
      files: new Map([...(files ?? [])].map(([href, { card, placement }]) => [href, { node: <FilePreviewCard key={card.id} card={card} />, placement }])),
    };
  };

  return (
    <TooltipProvider delayDuration={300}>
      {groups.map((group, index) => index < earlierGroupsPending ? null : (
        <Fragment key={groupIds[index][0]}>
          {cardsByGroup.get(index)?.map((card) => <FilePreviewCard key={card.id} card={card} />)}
          {visualizations.moved.has(index) ? null : <LinkAnchorContext.Provider value={groupIds[index][0]}>
            <ShownFileLinksContext.Provider value={stableShownLinks.get(groupIds[index][0]) ?? noLinks}>
              <WovenMediaContext.Provider value={wovenMediaFor(index)}>
                {renderGroup(group)}
              </WovenMediaContext.Provider>
            </ShownFileLinksContext.Provider>
          </LinkAnchorContext.Provider>}
        </Fragment>
      ))}
      {trailingCards.map((card) => <FilePreviewCard key={card.id} card={card} />)}
      <ImageLightbox image={selectedImage} onClose={() => setSelectedImage(undefined)} />
    </TooltipProvider>
  );

  function renderGroup(group: (typeof groups)[number]): ReactElement {
    if (group.kind === "activity-run") {
      const isActiveRun = isStreaming && !group.hasFollowingFinalAnswer && (
        activeRequestId
          ? group.messages.some((message) => message.requestId === activeRequestId)
          : group.turn === groups[groups.length - 1]?.turn
      );
      return (
        <ActivityRunMessages
          messages={group.messages}
          isActiveRun={isActiveRun}
          hasFinalAnswer={group.hasFollowingFinalAnswer}
          animatedActivityId={animatedActivityId}
        />
      );
    }
    return (
      <ChatMessageItem
        message={group.message}
        canCopyMessage={copyableAssistantMessageIds.has(group.message.id)}
        onOpenImage={setSelectedImage}
      />
    );
  }
}

const noLinks: ReadonlySet<string> = new Set();
const LATEST_GROUPS_SHOWN_FIRST = 40;
const EARLIER_GROUPS_PER_STEP = 160;

function revealImmediately(reveal: () => void): void {
  reveal();
}

function whenIdle(run: () => void): () => void {
  if (typeof window.requestIdleCallback === "function") {
    const handle = window.requestIdleCallback(run, { timeout: 100 });
    return () => window.cancelIdleCallback(handle);
  }
  const handle = window.setTimeout(run, 0);
  return () => window.clearTimeout(handle);
}

function presentHistory(storedMessages: ChatMessage[], activeRequestId: string | undefined, isStreaming: boolean) {
  const messages = chatMessagesForPresentation(storedMessages);
  const animatedActivityId = findLatestAnimatedActivityId(messages);
  const finalIds = findFinalAssistantMessageIds(messages);
  const completedIds = findCompletedAssistantMessageIds(messages, finalIds, { activeRequestId, isStreaming });
  const groups = groupMessages(messages, finalIds, completedIds);
  const lastGroupByTurn = new Map(groups.map((group) => [group.turn, group]));
  const copyableAssistantMessageIds = new Set(
    [...lastGroupByTurn.values()].flatMap((group) =>
      group.kind === "single" && completedIds.has(group.message.id) ? [group.message.id] : []
    )
  );
  const groupIds = groups.map((group) => group.kind === "single" ? [group.message.id] : group.messages.map((message) => message.id));
  return { animatedActivityId, finalIds, groups, groupIds, copyableAssistantMessageIds };
}

function placeFileCards(
  groups: ReturnType<typeof groupMessages<ChatMessage>>,
  groupIds: string[][],
  cards: FilePreviewCardState[],
  suppressed: ReadonlySet<string> | undefined,
  linkIndex: ArtifactLinkIndex
) {
  const groupIndexByMessageId = new Map(groupIds.flatMap((ids, index) => ids.map((id) => [id, index] as const)));
  const cardsByGroup = new Map<number, FilePreviewCardState[]>();
  const trailingCards: FilePreviewCardState[] = [];
  const shownLinks = new Map<string, Set<string>>();
  const wovenCards = new Map<string, Map<string, { card: FilePreviewCardState; placement: WovenFile["placement"] }>>();
  const placed = new Set<string>();
  const claimed = new Set(cards.flatMap((card) => card.key ? [card.key] : []));
  groups.forEach((group, index) => {
    if (!suppressed || group.kind !== "single" || !isAssistantTextMessage(group.message) || group.message.visualization) return;
    const message = group.message;
    const here: FilePreviewCardState[] = [];
    const shown = new Set<string>();
    const woven = new Map<string, { card: FilePreviewCardState; placement: WovenFile["placement"] }>();
    for (const link of linkIndex.links(message.id, message.content)) {
      const id = `auto:${message.id}:${link.key}`;
      const open = cards.find((card) => card.anchorId === message.id && !placed.has(card.id) && (card.id === id || card.key === link.key));
      if (!open && suppressed.has(link.key)) continue;
      const inline = isMediaPath(link.key) && (link.standalone || link.inParagraph) && linkOccurrences(message.content, link.href) === 1;
      const target = (card: FilePreviewCardState) => inline ? woven.set(link.href, { card, placement: link.standalone ? "replace" : "after" }) : here.push(card);
      if (open) {
        target(open);
        placed.add(open.id);
      } else if (!claimed.has(link.key)) {
        target({ id, anchorId: message.id, requested: link.href, key: link.key, loading: false, requestId: 0, mode: "source", auto: true, pending: true });
      } else {
        if (link.standalone && cards.some((card) => card.key === link.key && card.anchorId === message.id)) shown.add(link.href);
        continue;
      }
      claimed.add(link.key);
      if (link.standalone) shown.add(link.href);
    }
    if (here.length) cardsByGroup.set(index, here);
    if (woven.size) wovenCards.set(message.id, woven);
    if (shown.size) shownLinks.set(message.id, shown);
  });
  linkIndex.forgetUnseen();
  for (const card of cards) {
    if (placed.has(card.id)) continue;
    const index = card.anchorId === undefined ? undefined : groupIndexByMessageId.get(card.anchorId);
    if (index === undefined) trailingCards.push(card);
    else cardsByGroup.set(index, [...(cardsByGroup.get(index) ?? []), card]);
  }
  return { cardsByGroup, trailingCards, shownLinks, wovenCards };
}

function linkOccurrences(markdown: string, href: string): number {
  const escaped = href.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return markdown.match(new RegExp(`\\]\\(<?${escaped}>?(?:\\s+"[^"]*")?\\)`, "g"))?.length ?? 0;
}

function useStableSets(sets: Map<string, Set<string>>): Map<string, ReadonlySet<string>> {
  const previous = useRef(new Map<string, ReadonlySet<string>>());
  const next = new Map<string, ReadonlySet<string>>();
  for (const [id, set] of sets) {
    const old = previous.current.get(id);
    next.set(id, old && old.size === set.size && [...set].every((item) => old.has(item)) ? old : set);
  }
  previous.current = next;
  return next;
}
