import { useThreadHost } from "../../host.js";
import { CommandButton } from "../../../detent/ui/CommandButton.js";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import {
  hasAnyWorktreeIdentity,
  hasCompleteWorktreeIdentity,
  isHomeThread,
  isSpecEffectivelyArchived,
  type ApprovalRequest,
  type ApprovalResponse,
  type AppSnapshot,
  type SpecRecord,
  type ThreadRecord,
  type WorkspaceRecord
} from "../../shared/models.js";
import { conversationKey, resolveSelectedThreadId } from "../../shared/snapshotUtils.js";
import { ChevronDownIcon, ChevronRightIcon, PlusIcon } from "../../components/ui/icons.js";
import { useChatState, type ChatSubmitRequest } from "./useChatState.js";
import type { ComposerDraftStore } from "./composerDraft.js";
import { useChatIntroFlow, type ChatIntroError } from "./useChatIntroFlow.js";
import { ChatIntroHero } from "./components/ChatIntroHero.js";
import { ApprovalPanel } from "./components/ApprovalPanel.js";
import { BackgroundTasksBar } from "./components/BackgroundTasksBar.js";
import { ActiveWork } from "./ActiveWork.js";
import { ChatComposer } from "./components/ChatComposer.js";
import {
  ChatDisambiguationFlow,
  createInitialChatDisambiguationDraft,
  type ChatDisambiguationDraftState
} from "./components/ChatDisambiguationFlow.js";
import { ChatMessageList } from "./components/ChatMessageList.js";
import { useComposerDefaultFocus } from "./composerFocus.js";
import { useTranscriptScroll } from "./useTranscriptScroll.js";
import { useHomeView, type HomeViewOptions } from "./homeView.js";
import { useComposerOptions } from "../../host.js";
import { extractComposerMessageHistory } from "./composerUtils.js";
import { formatPrimaryShortcut } from "../../app/platform.js";
import { describeModelFallback } from "../../../models/thread/modelFallback.js";

type ChatPaneProps = {
  snapshot: AppSnapshot;
  isMacOS?: boolean;
  updateSnapshot: (next: AppSnapshot) => void;
  focusComposerRequestToken?: number;
  isHidden?: boolean;
  onApprovalRespond?: (request: ApprovalRequest, response: ApprovalResponse) => void;
  appName?: string;
  drafts?: ComposerDraftStore;
  view?: HomeViewOptions;
  onCancelWork?: (target: { workspaceId: string; threadId: string }) => void;
  openWork?: (target: { workspaceId: string; threadId: string }) => void;
};

export function ChatPane({
  snapshot,
  isMacOS = true,
  updateSnapshot,
  focusComposerRequestToken = 0,
  isHidden = false,
  onApprovalRespond,
  appName,
  openWork,
  onCancelWork,
  view,
  drafts
}: ChatPaneProps): ReactElement {
  const host = useThreadHost();
  const options = useComposerOptions();
  const selectedThreadUi = snapshot.selectedThreadUi ?? snapshot.selectedSpecUi;
  const selectedThread = snapshot.selectedThread;
  const selectedThreadId = resolveSelectedThreadId(snapshot);
  const pendingUserInputRequest = selectedThreadUi?.pendingPrompt?.kind === "user_input"
    ? selectedThreadUi.pendingPrompt.request
    : undefined;
  const pendingApprovalRequest = selectedThreadUi?.pendingPrompt?.kind === "approval"
    ? selectedThreadUi.pendingPrompt.request
    : undefined;
  const {
    authState,
    canSend,
    chatDraft,
    composerPlaceholder,
    selectedModel,

    availableModels,
    modelError,
    selectedReasoningEffort,
    availableReasoningOptions,
    reasoningError,
    selectedServiceTier,
    selectedApprovalMode,
    fastModeError,
    approvalModeError,
    streamActionError,
    isModelRefreshing,
    isStreamingSubmitPending,
    isLoggedIn,
    visibleChatMessages,
    imageAttachments,
    fileAttachments,
    setChatDraft,
    setImageAttachments,
    setFileAttachments,

    setChatModel,
    setChatReasoning,
    setServiceTier,
    setApprovalMode,
    sendChat,
    cancelStream,
  } = useChatState({
    snapshot,
    updateSnapshot,
    appName,
    drafts
  });
  const {
    execution,
    hasWorkspaces,
    hasSelectedWorkspace,
    showIntro,
    introWorkspaceSelectorOpen,
    introMessage,
    introError,
    hasPendingIntroModelSelection,
    hasPendingIntroReasoningSelection,
    effectiveModelId,
    effectiveReasoningOptions,
    effectiveReasoningEffort,
    effectiveServiceTier,
    effectiveApprovalMode,
    selectWorkspace,
    createWorkspaceInline,
    handleAddWorkspace,
    handleComposerSubmit,
    handleModelChange,
    handleReasoningChange,
    handleServiceTierChange,
    handleApprovalModeChange
  } = useChatIntroFlow({
    snapshot,
    availableModels,
    selectedModel,
    availableReasoningOptions,
    selectedReasoningEffort,
    selectedServiceTier,
    selectedApprovalMode,
    setChatModel,
    setChatReasoning,
    setServiceTier,
    setApprovalMode,
    sendChat,
    updateSnapshot,
  });
  const hasSelectedThread = Boolean(selectedThread ?? snapshot.selectedSpec);
  const isStreaming = selectedThreadUi?.isStreaming ?? false;
  const backgroundTasks = snapshot.selectedThreadUi?.backgroundTasks;
  const stopBackgroundTasks = useCallback(async (taskIds?: string[]): Promise<void> => {
    updateSnapshot(await host.stopBackgroundTasks({ taskIds }));
  }, [host, updateSnapshot]);
  const hasComposerInput =
    Boolean(chatDraft.trim()) ||
    imageAttachments.length > 0 ||
    fileAttachments.length > 0;
  const executionAuthenticated = isLoggedIn || execution === "remote";
  const hasUsableAgent = authState === "authenticated" || availableModels.some(model => model.hostManaged);
  const showConversation = hasUsableAgent || isHomeThread(selectedThread);
  const effectiveModelError = hasPendingIntroModelSelection ? undefined : modelError;
  const effectiveReasoningError =
    hasPendingIntroModelSelection || hasPendingIntroReasoningSelection ? undefined : reasoningError;
  const composerError =
    streamActionError ?? effectiveModelError ?? effectiveReasoningError ?? fastModeError ?? approvalModeError;
  const isEffectiveModelReady = !effectiveModelError && Boolean(effectiveModelId);
  const isEffectiveReasoningReady =
    !effectiveReasoningError && (effectiveReasoningOptions.length === 0 || Boolean(effectiveReasoningEffort));
  const canSendWithIntroSelections =
    hasComposerInput &&
    executionAuthenticated &&
    !isStreaming &&
    !hasSelectedThread &&
    isEffectiveModelReady &&
    isEffectiveReasoningReady;
  const composerCanSend = canSend || canSendWithIntroSelections ||
    (execution === "remote" && hasComposerInput && isEffectiveModelReady && isEffectiveReasoningReady);
  const composerEffectivePlaceholder =
    !isStreaming &&
    !hasSelectedThread &&
    isEffectiveModelReady &&
    isEffectiveReasoningReady
      ? "Ask a question, plan a change, or start building…"
      : composerPlaceholder;
  const canEditModelSelection = (options.settings?.includes("model") ?? true) && (executionAuthenticated || hasUsableAgent) && hasSelectedWorkspace;

  const canEditReasoningSelection = (executionAuthenticated || hasUsableAgent) && hasSelectedWorkspace && Boolean(effectiveModelId);
  const canEditServiceTierSelection = (executionAuthenticated || hasUsableAgent) && hasSelectedWorkspace && !availableModels.find(model => model.id === effectiveModelId)?.hostManaged;
  const canEditApprovalModeSelection = (executionAuthenticated || hasUsableAgent) && hasSelectedWorkspace;
  const isComposerLocked = Boolean(selectedThreadUi?.pendingPrompt);
  const selectedSpecBanner = selectedThreadUi?.codexBanner;
  const skillCatalogCwd = resolveSkillCatalogCwd(snapshot.workspace, snapshot.selectedSpec, selectedThread);
  const skillCatalogScope = useMemo(
    () => (isHomeThread(selectedThread) ? homeSkillCatalogScope(snapshot.workspaces) : undefined),
    [selectedThread, snapshot.workspaces]
  );
  const selectedPendingThreadCreation = useMemo(() => (
    snapshot.pendingThreadCreations?.find((creation) =>
      creation.workspaceId === snapshot.selectedWorkspaceId &&
      creation.threadId === selectedThreadId
    )
  ), [selectedThreadId, snapshot.pendingThreadCreations, snapshot.selectedWorkspaceId]);
  const selectedThreadTitleLoader = useMemo(() => (
    snapshot.threadTitleLoaders?.find((loader) =>
      loader.workspaceId === snapshot.selectedWorkspaceId &&
      loader.threadId === selectedThreadId
    )
  ), [selectedThreadId, snapshot.selectedWorkspaceId, snapshot.threadTitleLoaders]);
  const showThreadCreationInterstitial = Boolean(selectedPendingThreadCreation || selectedThreadTitleLoader);
  const [userInputDraftsByKey, setUserInputDraftsByKey] = useState<Record<string, ChatDisambiguationDraftState>>({});
  const scopeKey = conversationKey(snapshot.selectedWorkspaceId, selectedThreadId);
  const selectedUserInputDraftPrefix = snapshot.selectedWorkspaceId && selectedThreadId
    ? scopeKey
    : undefined;
  const knownUserInputDraftPrefixes = useMemo(() => {
    const prefixes = new Set<string>();
    for (const workspace of snapshot.workspaces) {
      const draftSources = (workspace.threads?.length ?? 0) > 0 ? workspace.threads : workspace.specs;
      for (const item of draftSources) {
        prefixes.add(conversationKey(workspace.id, item.id));
      }
    }
    if (selectedUserInputDraftPrefix) {
      prefixes.add(selectedUserInputDraftPrefix);
    }
    return prefixes;
  }, [selectedUserInputDraftPrefix, snapshot.workspaces]);
  const pendingUserInputDraftKey = selectedUserInputDraftPrefix && pendingUserInputRequest
    ? `${selectedUserInputDraftPrefix}${pendingUserInputRequest.id}`
    : undefined;
  const pendingUserInputDraft = useMemo(() => {
    if (!pendingUserInputRequest) {
      return undefined;
    }
    if (pendingUserInputDraftKey) {
      return userInputDraftsByKey[pendingUserInputDraftKey] ?? createInitialChatDisambiguationDraft(pendingUserInputRequest);
    }
    return createInitialChatDisambiguationDraft(pendingUserInputRequest);
  }, [pendingUserInputDraftKey, pendingUserInputRequest, userInputDraftsByKey]);
  const composerMessageHistory = useMemo(
    () => extractComposerMessageHistory(visibleChatMessages),
    [visibleChatMessages]
  );

  useEffect(() => {
    setUserInputDraftsByKey((previous) => {
      let next: Record<string, ChatDisambiguationDraftState> | undefined;
      const mutableNext = (): Record<string, ChatDisambiguationDraftState> => {
        next ??= { ...previous };
        return next;
      };
      const isKnownDraftKey = (key: string): boolean => {
        for (const prefix of knownUserInputDraftPrefixes) {
          if (key.startsWith(prefix)) {
            return true;
          }
        }
        return false;
      };

      for (const key of Object.keys(previous)) {
        const isStaleForSelectedSpec =
          selectedUserInputDraftPrefix !== undefined &&
          key.startsWith(selectedUserInputDraftPrefix) &&
          key !== pendingUserInputDraftKey;
        if (!isKnownDraftKey(key) || isStaleForSelectedSpec) {
          delete mutableNext()[key];
        }
      }

      const candidateNext = next ?? previous;
      if (pendingUserInputDraftKey && pendingUserInputRequest && !candidateNext[pendingUserInputDraftKey]) {
        mutableNext()[pendingUserInputDraftKey] = createInitialChatDisambiguationDraft(pendingUserInputRequest);
      }

      return next ?? previous;
    });
  }, [knownUserInputDraftPrefixes, pendingUserInputDraftKey, pendingUserInputRequest, selectedUserInputDraftPrefix]);

  const handleUserInputDraftChange = useCallback((nextDraft: ChatDisambiguationDraftState): void => {
    if (!pendingUserInputDraftKey) {
      return;
    }
    setUserInputDraftsByKey((previous) => ({
      ...previous,
      [pendingUserInputDraftKey]: nextDraft
    }));
  }, [pendingUserInputDraftKey]);

  const handleUserInputDraftResolved = useCallback((): void => {
    if (!pendingUserInputDraftKey) {
      return;
    }
    setUserInputDraftsByKey((previous) => {
      if (!previous[pendingUserInputDraftKey]) {
        return previous;
      }
      const next = { ...previous };
      delete next[pendingUserInputDraftKey];
      return next;
    });
  }, [pendingUserInputDraftKey]);

  const chatLogRef = useRef<HTMLDivElement>(null);
  const composerTextareaRef = useRef<HTMLTextAreaElement>(null);
  const composerGroupRef = useRef<HTMLDivElement>(null);
  const focusQuestion = useRef<() => void>(null);
  const {
    hasReadingPosition,
    showScrollToBottom,
    handleChatScroll,
    scrollToBottom,
    followLatest,
    followIfNearBottom,
    readTranscript,
    restoreTranscript,
    revealEarlierMessages
  } = useTranscriptScroll(chatLogRef, scopeKey, showConversation, view);
  useHomeView(view?.ref, scopeKey, chatDraft, composerTextareaRef, composerGroupRef, readTranscript, restoreTranscript, followLatest);
  const focusComposerTextarea = useCallback((): void => {
    const textarea = composerTextareaRef.current;
    if (!textarea || textarea.disabled) {
      return;
    }
    textarea.focus();
  }, []);

  const submitAndFollow = useCallback((request: ChatSubmitRequest) => {
    followLatest();
    return handleComposerSubmit(request);
  }, [followLatest, handleComposerSubmit]);

  useEffect(() => {
    followIfNearBottom();
  }, [followIfNearBottom, showIntro, visibleChatMessages.length, pendingApprovalRequest, pendingUserInputRequest]);

  useComposerDefaultFocus(
    composerTextareaRef,
    isHidden ? undefined : scopeKey,
    hasWorkspaces && hasSelectedWorkspace && isLoggedIn && !isComposerLocked
  );

  useEffect(() => {
    if (focusComposerRequestToken < 1) {
      return;
    }
    focusComposerTextarea();
  }, [focusComposerRequestToken, focusComposerTextarea]);

  const handleApprovalRespond = useCallback((response: ApprovalResponse): void => {
    if (!pendingApprovalRequest) {
      return;
    }
    onApprovalRespond?.(pendingApprovalRequest, response);
  }, [onApprovalRespond, pendingApprovalRequest]);

  return (
    <section className="pane pane-chat" data-testid="chat-panel">
      <div className="chat flex min-h-0 flex-1 flex-col">
        {snapshot.repoBanner ? (
          <div className="chat-banner mx-7 mt-4 rounded-[12px] border border-[color:var(--stroke-subtle)] bg-[color:var(--surface-elevated)] px-3 py-2 text-xs text-[color:var(--text-secondary)] shadow-[var(--shadow-panel)] max-[960px]:mx-4 max-[960px]:mt-3">
            {snapshot.repoBanner}
          </div>
        ) : null}

        {!showConversation && <div role="status" className="chat-banner">
          {authState === "checking" ? "Connecting…" : selectedSpecBanner ?? "Messaging is unavailable."}
        </div>}
        {showConversation ? (
          <>
            <div ref={chatLogRef} onScroll={handleChatScroll} className="chat-log flex flex-1 flex-col overflow-auto px-7 py-5 [scrollbar-gutter:stable_both-edges] max-[1200px]:pr-[var(--gap-composer-tools)] max-[961px]:pl-4 max-[961px]:py-3.5">
              <div className="chat-log-column mx-auto flex w-full max-w-[var(--chat-column-max-width)] flex-1 flex-col gap-0">
                {selectedSpecBanner ? (
                  <div className="chat-banner rounded-[12px] border border-[color:var(--stroke-subtle)] bg-[color:var(--surface-elevated)] px-3 py-2 text-xs text-[color:var(--text-primary)] shadow-[var(--shadow-panel)]">
                    {selectedSpecBanner}
                  </div>
                ) : null}
                {snapshot.codexModelState.modelFallback ? (
                  <div className="chat-banner rounded-[12px] border border-[color:var(--stroke-subtle)] bg-[color:var(--surface-elevated)] px-3 py-2 text-xs text-[color:var(--text-primary)] shadow-[var(--shadow-panel)]" data-testid="chat-model-fallback">
                    {describeModelFallback(snapshot.codexModelState.modelFallback)}
                  </div>
                ) : null}
                {showThreadCreationInterstitial ? (
                  <div className="chat-empty-state-shell" data-testid="chat-thread-creation-state">
                    <div className="chat-empty-state">
                      <ChatIntroHero
                        key={selectedThreadId ? `thread-creation:${selectedThreadId}` : "thread-creation"}
                        variant="creating-thread"
                      />
                    </div>
                  </div>
                ) : showIntro ? (
                  <div className="chat-empty-state-shell" data-testid="chat-empty-state">
                    <div className="chat-empty-state">
                      <ChatIntroHero
                      />
                      {introError ? <ChatIntroErrorPanel error={introError} /> : null}
                      {!hasWorkspaces && host.addWorkspace ? (
                        <div className="chat-empty-state-actions">
                          <CommandButton variant="intro"
                            className="intro-action-primary"
                            onClick={handleAddWorkspace}
                          >
                            <span className="intro-action-label flex-1 inline-flex items-center gap-2 font-semibold">
                              <span className="cta-icon" aria-hidden="true"><PlusIcon className="size-3.5" /></span>
                              <span className="cta-label">Add workspace</span>
                            </span>
                            <span className="intro-action-kbd font-mono text-xs py-[var(--gap-badge)] px-2 rounded-sm">{formatPrimaryShortcut("O", isMacOS)}</span>
                          </CommandButton>
                        </div>
                      ) : null}
                      {introWorkspaceSelectorOpen && hasWorkspaces ? (
                        <div className="chat-empty-state-actions chat-empty-state-selector">
                          {introMessage ? <div className="chat-empty-state-message">{introMessage}</div> : null}
                          <div className="flex flex-col gap-1">
                            {snapshot.workspaces.map((workspace) => (
                              <CommandButton variant="intro"
                                key={workspace.id}
                                className="intro-action-secondary"
                                onClick={() => void selectWorkspace(workspace.id)}
                              >
                                <span className="intro-action-label flex-1 inline-flex items-center gap-2 font-semibold">{workspace.name}</span>
                                <ChevronRightIcon className="size-3.5 text-[color:var(--text-tertiary)]" />
                              </CommandButton>
                            ))}
                            {host.addWorkspace && <CommandButton variant="intro"
                              className="intro-action-secondary"
                              onClick={() => void createWorkspaceInline()}
                            >
                              <span className="intro-action-label flex-1 inline-flex items-center gap-2 font-semibold">
                                <span className="cta-icon" aria-hidden="true"><PlusIcon className="size-3.5" /></span>
                                <span className="cta-label">Create new workspace</span>
                              </span>
                            </CommandButton>}
                          </div>
                        </div>
                      ) : null}
                    </div>
                  </div>
                ) : null}
                {!showThreadCreationInterstitial ? (
                  <>
                    <ChatMessageList
                      key={`${snapshot.selectedWorkspaceId}:${selectedThreadId}`}
                      messages={visibleChatMessages}
                      activeRequestId={snapshot.selectedSpecUi?.activeRequestId}
                      isStreaming={snapshot.selectedSpecUi?.isStreaming ?? false}
                      latestFirst={!hasReadingPosition}
                      revealEarlierMessages={revealEarlierMessages}
                    />
                    {pendingUserInputRequest && pendingUserInputDraft ? (
                      <ChatDisambiguationFlow
                        key={pendingUserInputDraftKey}
                        focusRef={focusQuestion}
                        request={pendingUserInputRequest}
                        workspaceId={snapshot.selectedWorkspaceId}
                        specId={selectedThreadId}
                        draft={pendingUserInputDraft}
                        onDraftChange={handleUserInputDraftChange}
                        onDraftResolved={handleUserInputDraftResolved}
                        updateSnapshot={updateSnapshot}
                      />
                    ) : null}
                  </>
                ) : null}
              </div>
            </div>

            {showScrollToBottom ? (
              <div className="relative">
                <CommandButton variant="scroll"
                  onClick={scrollToBottom}
                  aria-label="Scroll to bottom"
                >
                  <ChevronDownIcon className="size-3.5" />
                </CommandButton>
              </div>
            ) : null}

            {hasWorkspaces ? (
              <>
                <ApprovalPanel
                  request={pendingApprovalRequest}
                  onRespond={handleApprovalRespond}
                />
                <BackgroundTasksBar tasks={backgroundTasks} onStop={stopBackgroundTasks} />
                <ChatComposer
                  activeWork={snapshot.activeWork && openWork ? (
                    <ActiveWork snapshot={snapshot} open={openWork} onCancelWork={onCancelWork} />
                  ) : undefined}
                  chatDraft={chatDraft}
                  onChatDraftChange={setChatDraft}
                  imageAttachments={imageAttachments}
                  messageHistory={composerMessageHistory}
                  messageHistoryScopeKey={scopeKey}
                  onImageAttachmentsChange={setImageAttachments}
                  fileAttachments={fileAttachments}
                  onFileAttachmentsChange={setFileAttachments}
                  composerPlaceholder={composerEffectivePlaceholder}
                  composerError={composerError}
                  effectiveModelId={effectiveModelId}

                  availableModels={availableModels}
                  hiddenModelIds={snapshot.appSettings?.hiddenModelIds}
                  effectiveReasoningEffort={effectiveReasoningEffort}
                  effectiveReasoningOptions={effectiveReasoningOptions}
                  selectedServiceTier={effectiveServiceTier}
                  selectedApprovalMode={effectiveApprovalMode}
                  execution={execution}

                  canEditModelSelection={canEditModelSelection}
                  canEditReasoningSelection={canEditReasoningSelection}
                  canEditServiceTierSelection={canEditServiceTierSelection}
                  canEditApprovalModeSelection={canEditApprovalModeSelection}
                  isModelRefreshing={isModelRefreshing}
                  isLoggedIn={executionAuthenticated || isHomeThread(selectedThread)}
                  hasSelectedWorkspace={hasSelectedWorkspace}
                  skillCatalogCwd={skillCatalogCwd}
                  skillCatalogScope={skillCatalogScope}
                  canSend={composerCanSend}
                  isStreaming={isStreaming}
                  isSubmitPending={isStreamingSubmitPending}
                  isInputLocked={isComposerLocked && !pendingUserInputRequest}
                  onAnswerQuestion={pendingUserInputRequest ? () => focusQuestion.current?.() : undefined}

                  onModelChange={handleModelChange}
                  onReasoningChange={handleReasoningChange}
                  onServiceTierChange={handleServiceTierChange}
                  onApprovalModeChange={handleApprovalModeChange}
                  onSubmit={submitAndFollow}
                  onCancelStream={() => void cancelStream()}
                  stopLabel={backgroundTasks?.length ? "Stop turn. Background tasks keep running." : undefined}
                  textareaRef={composerTextareaRef}
                  groupRef={view ? composerGroupRef : undefined}
                  preserveFocus={view?.preserveComposerFocus}
                  onFocusChange={view?.onComposerFocusChange}
                />
              </>
            ) : null}
          </>
        ) : null}
      </div>
    </section>
  );
}

function ChatIntroErrorPanel({ error }: { error: ChatIntroError }): ReactElement {
  const host = useThreadHost();
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");

  useEffect(() => {
    setCopyState("idle");
  }, [error]);

  useEffect(() => {
    if (copyState !== "copied") {
      return;
    }
    const timeout = window.setTimeout(() => setCopyState("idle"), 1600);
    return () => window.clearTimeout(timeout);
  }, [copyState]);

  const copyDetails = useCallback((): void => {
    if (!error.details) {
      return;
    }
    void host.copyText(error.details)
      .then(() => setCopyState("copied"))
      .catch(() => setCopyState("error"));
  }, [error.details]);

  return (
    <div className="chat-intro-error" data-testid="chat-intro-error">
      <div className="chat-intro-error-message">{error.message}</div>
      {error.details ? (
        <details className="chat-intro-error-details">
          <summary>Technical details</summary>
          <div className="chat-intro-error-details-actions">
            <CommandButton variant="embedded" className="chat-intro-error-copy" onClick={copyDetails}>
              {copyState === "copied" ? "Copied" : copyState === "error" ? "Retry copy" : "Copy details"}
            </CommandButton>
          </div>
          <pre data-testid="chat-intro-error-details">{error.details}</pre>
        </details>
      ) : null}
    </div>
  );
}

function homeSkillCatalogScope(workspaces: readonly WorkspaceRecord[]): string {
  return workspaces
    .filter((workspace) => !workspace.isArchived)
    .map((workspace) => JSON.stringify([workspace.id, workspace.name, workspace.repo.path]))
    .join("\n");
}

function resolveSkillCatalogCwd(
  workspace: WorkspaceRecord | undefined,
  spec: SpecRecord | undefined,
  thread: ThreadRecord | undefined
): string | undefined {
  if (!workspace) {
    return undefined;
  }
  if (thread && !thread.spec) {
    return thread.worktree?.path ?? workspace.repo.path;
  }
  if (!spec || !hasAnyWorktreeIdentity(spec)) {
    return workspace.repo.path;
  }
  if (
    isSpecEffectivelyArchived(spec) ||
    spec.lifecycleState !== "active" ||
    !hasCompleteWorktreeIdentity(spec)
  ) {
    return undefined;
  }
  return spec.worktreePath;
}
