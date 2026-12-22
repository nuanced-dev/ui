import { CommandButton } from "../../../../detent/ui/CommandButton.js";
import { formatActivityRunSummary } from "../../../../models/chatPresentation.js";
import { memo, useState, type ReactElement, type ReactNode } from "react";
import type {
  ActivityChatMessage,
  ChatMessage,
  CollaborationAgentActivity,
  CollaborationAgentActivityState,
  TextChatMessage
} from "../../../shared/models.js";
import { cn } from "../../../lib/utils.js";
import { ChevronDownIcon, ChevronRightIcon } from "../../../components/ui/icons.js";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../../components/ui/tooltip.js";
import { AppToolActivityDetails, hasAppToolDetails, useAppToolThreadTitle } from "./AppToolActivityDetails.js";
import { AssistantTextMessage, isAssistantTextMessage } from "./AssistantTextMessage.js";
import { activityRunDuration } from "./activityRunDuration.js";

function isInlineActivityMessage(message: ChatMessage): message is ActivityChatMessage {
  return message.kind === "activity";
}

export function findLatestAnimatedActivityId(messages: ChatMessage[]): string | undefined {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (isInlineActivityMessage(message)) {
      return message.activityState === "running" ? message.id : undefined;
    }
  }
  return undefined;
}

function ActivityToolOutputToggle({
  isExpanded,
  onToggle,
  label = "activity details"
}: {
  isExpanded: boolean;
  onToggle: () => void;
  label?: string;
}): ReactElement {
  return (
    <CommandButton variant="embedded"
      className="activity-row-output-toggle"
      onClick={onToggle}
      aria-expanded={isExpanded}
      aria-label={isExpanded ? `Hide ${label}` : `Show ${label}`}
    >
      {isExpanded ? <ChevronDownIcon /> : <ChevronRightIcon />}
    </CommandButton>
  );
}

function ActivitySummaryMeta({
  fullText,
  children
}: {
  fullText: string;
  children: ReactNode;
}): ReactElement {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <Tooltip open={isOpen} onOpenChange={setIsOpen}>
      <TooltipTrigger asChild>
        <CommandButton variant="embedded"
          className="activity-row-meta"
          onPointerDown={(event) => {
            if (event.pointerType !== "touch") {
              return;
            }
            event.preventDefault();
            setIsOpen((current) => !current);
          }}
          onClick={(event) => event.preventDefault()}
        >
          {children}
        </CommandButton>
      </TooltipTrigger>
      <TooltipContent
        align="start"
        className="whitespace-normal break-words text-left font-normal leading-[1.4]"
        style={{ maxWidth: "min(66ch, calc(100vw - 24px))" }}
      >
        {fullText}
      </TooltipContent>
    </Tooltip>
  );
}

function formatActivityCommandDirectory(commandCwd: string | undefined): string {
  const trimmed = commandCwd?.trim().replace(/[\\/]+$/, "");
  if (!trimmed) {
    return "dir";
  }
  const parts = trimmed.split(/[\\/]+/);
  return parts[parts.length - 1] || trimmed;
}

function buildActivityToolOutputText(message: ActivityChatMessage): string {
  const toolOutput = message.activityToolOutput ?? "";
  const command = message.activityCommandDisplay ?? message.activityCommandPreview;
  if (!command) {
    return toolOutput;
  }
  return `${formatActivityCommandDirectory(message.activityCommandCwd)} $ ${command}\n${toolOutput}`;
}

function ActivityFilePathList({ filePaths }: { filePaths: string[] }): ReactElement {
  return (
    <ul className="activity-row-file-list">
      {filePaths.map((filePath) => (
        <li key={filePath}>{filePath}</li>
      ))}
    </ul>
  );
}

function normalizeCollaborationPromptPreview(prompt: string | undefined): string | undefined {
  const normalized = prompt?.trim().replace(/\s+/g, " ");
  return normalized ? normalized : undefined;
}

function CollaborationPromptPreview({
  prompt,
  className
}: {
  prompt: string | undefined;
  className: string;
}): ReactElement | null {
  const preview = normalizeCollaborationPromptPreview(prompt);
  return preview ? <span className={className}>{`“${preview}”`}</span> : null;
}

type OrderedCollaborationAgentState = {
  label: string;
  state: CollaborationAgentActivityState;
};

function orderedCollaborationAgentStates(
  collaboration: CollaborationAgentActivity
): OrderedCollaborationAgentState[] {
  const receiverIds = collaboration.receiverThreadIds;
  const receiverSet = new Set(receiverIds);
  const orphanIds = Object.keys(collaboration.agentsStates)
    .filter((threadId) => !receiverSet.has(threadId))
    .sort((left, right) => left.localeCompare(right));
  const orderedIds = [...receiverIds, ...orphanIds];
  const useNumberedLabels = orderedIds.length > 1;
  return orderedIds.flatMap((threadId, index) => {
    const state = collaboration.agentsStates[threadId];
    if (!state) {
      return [];
    }
    return [{ label: useNumberedLabels ? `Agent ${index + 1}` : "Agent", state }];
  });
}

function humanizeCollaborationAgentStatus(status: string): string {
  const knownLabels: Record<string, string> = {
    pendingInit: "Pending",
    running: "Running",
    interrupted: "Interrupted",
    completed: "Completed",
    errored: "Errored",
    shutdown: "Shut down",
    notFound: "Not found"
  };
  const known = knownLabels[status];
  if (known) {
    return known;
  }
  const words = status
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim();
  return words ? `${words.charAt(0).toUpperCase()}${words.slice(1)}` : "Unknown";
}

function CollaborationActivityDetails({
  collaboration,
  states
}: {
  collaboration: CollaborationAgentActivity;
  states: OrderedCollaborationAgentState[];
}): ReactElement {
  const prompt = collaboration.prompt?.trim() ? collaboration.prompt : undefined;
  return (
    <div className="activity-row-collaboration-details">
      {prompt ? (
        <section className="activity-row-collaboration-section">
          <div className="activity-row-collaboration-heading">Prompt</div>
          <div className="activity-row-collaboration-prompt">{prompt}</div>
        </section>
      ) : null}
      {states.length > 0 ? (
        <section className="activity-row-collaboration-section">
          <div className="activity-row-collaboration-heading">Agent status</div>
          <div className="activity-row-collaboration-states">
            {states.map(({ label, state }) => (
              <div className="activity-row-collaboration-state" key={label}>
                <div className="activity-row-collaboration-state-label">
                  <span>{label}</span>
                  <span>{humanizeCollaborationAgentStatus(state.status)}</span>
                </div>
                {state.message ? <div className="activity-row-collaboration-message">{state.message}</div> : null}
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function InlineActivityMessage({
  message,
  isAnimated
}: {
  message: ActivityChatMessage;
  isAnimated: boolean;
}): ReactElement {
  const [isDetailsExpanded, setIsDetailsExpanded] = useState(false);
  const toolOutput = message.activityToolOutput;
  const toolOutputText = buildActivityToolOutputText(message);
  const activityFilePaths = message.activityFilePaths?.filter((filePath) => filePath.trim().length > 0) ?? [];
  const showFilePathList = activityFilePaths.length > 1;
  const collaboration = message.activityCollaboration;
  const collaborationStates = collaboration ? orderedCollaborationAgentStates(collaboration) : [];
  const hasCollaborationPrompt = Boolean(collaboration?.prompt?.trim());
  const hasCollaborationDetails = hasCollaborationPrompt || collaborationStates.length > 0;
  const appTool = message.activityAppTool;
  const appToolThreadTitle = useAppToolThreadTitle(appTool);
  const hasAppTool = hasAppToolDetails(appTool, appToolThreadTitle);
  const secondaryLabel = appToolThreadTitle ?? message.activityToolName;
  const hasActivityDetails = Boolean(toolOutput) || showFilePathList || hasCollaborationDetails || hasAppTool;
  const appToolFailed = Boolean(appTool?.failed);
  const activitySummaryMeta = [message.activityLabel, secondaryLabel, appToolFailed ? "Failed" : undefined].filter(Boolean).join(" · ");
  const row = (
    <div
      className={cn(
        "activity-row max-w-[66ch] max-[960px]:max-w-full",
        message.activityState,
        isAnimated && "activity-row-live"
      )}
    >
      <ActivitySummaryMeta fullText={activitySummaryMeta}>
        <span className="activity-row-label">{message.activityLabel}</span>
        {secondaryLabel ? (
          <span className="activity-row-tool">{secondaryLabel}</span>
        ) : null}
        {appToolFailed ? <span className="activity-row-failed">Failed</span> : null}
      </ActivitySummaryMeta>
      {message.activityCommandPreview ? (
        <code className="activity-row-command" title={message.activityCommandPreview}>
          {message.activityCommandPreview}
        </code>
      ) : null}
      <CollaborationPromptPreview
        prompt={collaboration?.prompt}
        className="activity-row-prompt-preview"
      />
      {hasActivityDetails ? (
        <ActivityToolOutputToggle
          isExpanded={isDetailsExpanded}
          onToggle={() => setIsDetailsExpanded((current) => !current)}
          label={
            hasAppTool && !toolOutput
              ? "tool details"
              : hasCollaborationDetails && !toolOutput && !showFilePathList
              ? "agent activity details"
              : showFilePathList && !toolOutput
                ? "edited files"
                : "activity details"
          }
        />
      ) : null}
    </div>
  );

  if (!hasActivityDetails) {
    return row;
  }

  return (
    <div className="activity-row-output-group max-w-[66ch] max-[960px]:max-w-full flex flex-col">
      {row}
      {isDetailsExpanded && collaboration && hasCollaborationDetails ? (
        <CollaborationActivityDetails collaboration={collaboration} states={collaborationStates} />
      ) : null}
      {isDetailsExpanded && appTool && hasAppTool ? <AppToolActivityDetails appTool={appTool} threadTitle={appToolThreadTitle} /> : null}
      {isDetailsExpanded && showFilePathList ? <ActivityFilePathList filePaths={activityFilePaths} /> : null}
      {isDetailsExpanded && toolOutput ? <pre className="activity-row-output">{toolOutputText}</pre> : null}
    </div>
  );
}

function ActivityRunMessage({
  message,
  animatedActivityId
}: {
  message: ActivityChatMessage | TextChatMessage;
  animatedActivityId?: string;
}): ReactElement {
  if (isInlineActivityMessage(message)) {
    return (
      <div className="chat-message chat-message-activity" data-anchor-id={message.id}>
        <InlineActivityMessage
          message={message}
          isAnimated={message.id === animatedActivityId}
        />
      </div>
    );
  }
  return <AssistantTextMessage message={message} canCopyMessage={false} />;
}

type ActivityRunMessagesProps = {
  messages: Array<ActivityChatMessage | TextChatMessage>;
  isActiveRun: boolean;
  hasFinalAnswer: boolean;
  animatedActivityId?: string;
};

export const ActivityRunMessages = memo(ActivityRunMessagesView, (previous, next) =>
  previous.isActiveRun === next.isActiveRun &&
  previous.hasFinalAnswer === next.hasFinalAnswer &&
  previous.animatedActivityId === next.animatedActivityId &&
  previous.messages.length === next.messages.length &&
  previous.messages.every((message, index) => message === next.messages[index])
);

function ActivityRunMessagesView({
  messages,
  isActiveRun,
  hasFinalAnswer,
  animatedActivityId
}: ActivityRunMessagesProps): ReactElement {
  const [isExpanded, setIsExpanded] = useState(false);
  const duration = activityRunDuration(messages);
  const isCollapsible = hasFinalAnswer && !isActiveRun && (
    messages.length > 1 || messages.some(isAssistantTextMessage)
  );

  if (!isCollapsible) {
    return (
      <>
        {messages.map((message) => (
          <ActivityRunMessage
            key={message.id}
            message={message}
            animatedActivityId={animatedActivityId}
          />
        ))}
      </>
    );
  }

  const summary = formatActivityRunSummary(messages.length);
  return (
    <div className="chat-message chat-message-activity activity-run" data-anchor-id={messages[0]?.id} data-anchor-members={messages.map((message) => message.id).join(" ")}>
      <CommandButton variant="embedded"
        className="activity-run-toggle"
        onClick={() => setIsExpanded((current) => !current)}
        aria-expanded={isExpanded}
        aria-label={isExpanded ? `Hide ${summary}` : `Show ${summary}`}
      >
        {isExpanded ? <ChevronDownIcon /> : <ChevronRightIcon />}
        <span className="activity-run-summary">{summary}</span>
        {duration ? <span className="activity-run-duration">{duration}</span> : null}
      </CommandButton>
      {isExpanded
        ? messages.map((message) => (
            <ActivityRunMessage message={message} key={message.id} />
          ))
        : null}
    </div>
  );
}
