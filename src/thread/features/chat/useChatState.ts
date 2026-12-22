import { useThreadHost } from "../../host.js";
import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { useComposerDraft, type ComposerDraftStore } from "./composerDraft.js";
import type {
  AppSnapshot,
  ChatMessage,

  CodexApprovalMode,
  CodexAuthState,
  CodexModel,
  CodexServiceTier
} from "../../shared/models.js";
import type { CodexImageInput } from "../../../models/codexImages.js";
import type { ResolvedSkillMention } from "../../../models/codexSkills.js";
import { conversationKey, resolveSelectedThreadId } from "../../shared/snapshotUtils.js";
import { toChatFileUploads, type ComposerFileAttachment } from "./composerFiles.js";
import { errorMessage } from "../../../docs/api.js";

type UseChatStateParams = {
  snapshot: AppSnapshot;
  updateSnapshot: (next: AppSnapshot) => void;
  appName?: string;
  drafts?: ComposerDraftStore;
};

export type ChatSubmitRequest = {
  initialExecution?: "remote";
  draft: string;
  images: CodexImageInput[];
  files?: ComposerFileAttachment[];
  skills?: ResolvedSkillMention[];
  initialChatModel?: string;
  initialReasoningEffort?: string;
  initialServiceTier?: CodexServiceTier;
  initialApprovalMode?: CodexApprovalMode;
};

type UseChatStateResult = {
  authState: CodexAuthState;
  canSend: boolean;
  chatDraft: string;
  composerPlaceholder: string;
  selectedModel?: string;

  availableModels: CodexModel[];
  modelError?: string;
  selectedReasoningEffort?: string;
  availableReasoningOptions: string[];
  reasoningError?: string;
  selectedServiceTier?: CodexServiceTier;
  selectedApprovalMode?: CodexApprovalMode;
  fastModeError?: string;
  approvalModeError?: string;
  streamActionError?: string;
  isModelRefreshing: boolean;
  isStreamingSubmitPending: boolean;
  isLoggedIn: boolean;
  visibleChatMessages: ChatMessage[];
  imageAttachments: CodexImageInput[];
  fileAttachments: ComposerFileAttachment[];
  setChatDraft: (value: string) => void;
  setImageAttachments: Dispatch<SetStateAction<CodexImageInput[]>>;
  setFileAttachments: Dispatch<SetStateAction<ComposerFileAttachment[]>>;

  setChatModel: (model: string) => Promise<void>;
  setChatReasoning: (reasoningEffort: string) => Promise<void>;
  setServiceTier: (serviceTier: CodexServiceTier) => Promise<void>;
  setApprovalMode: (approvalMode: CodexApprovalMode) => Promise<void>;
  sendChat: (request: ChatSubmitRequest) => Promise<AppSnapshot | void>;
  cancelStream: () => Promise<void>;
};

function isPlaceholderStreamingMessage(message: ChatMessage): boolean {
  return (
    message.kind === "text" &&
    message.role === "assistant" &&
    message.isStreaming === true &&
    message.content.trim().length === 0
  );
}

export function useChatState({
  snapshot,
  updateSnapshot,
  appName = "Nuanced",
  drafts
}: UseChatStateParams): UseChatStateResult {
  const host = useThreadHost();
  const composerDraft = useComposerDraft(
    conversationKey(snapshot.selectedWorkspaceId, resolveSelectedThreadId(snapshot)),
    drafts
  );
  const { text: chatDraft, images: imageAttachments, files: fileAttachments } = composerDraft.draft;
  const { setText: setChatDraft, setImages: setImageAttachments, setFiles: setFileAttachments } = composerDraft;
  const [streamActionError, setStreamActionError] = useState<string>();
  const [isStreamingSubmitPending, setIsStreamingSubmitPending] = useState(false);

  const authState = snapshot.codexServerStatus.authState;
  const selectedModel = snapshot.codexModelState.selectedModel;
  const availableModels = snapshot.codexModelState.models;
  const isLoggedIn = authState === "authenticated" || availableModels.some(model => model.id === selectedModel && model.hostManaged);
  const modelError = snapshot.codexModelState.fetchError ?? snapshot.codexModelState.selectionError;
  const selectedReasoningEffort = snapshot.codexModelState.selectedReasoningEffort;
  const availableReasoningOptions = snapshot.codexModelState.reasoningOptions;
  const reasoningError = snapshot.codexModelState.reasoningError;
  const selectedServiceTier = snapshot.codexModelState.selectedServiceTier;
  const selectedApprovalMode = snapshot.codexModelState.selectedApprovalMode;
  const fastModeError = snapshot.codexModelState.fastModeError;
  const approvalModeError = snapshot.codexModelState.approvalModeError;
  const selectedThreadUi = snapshot.selectedThreadUi ?? snapshot.selectedSpecUi;

  const isStreaming = selectedThreadUi?.isStreaming ?? false;
  const activeRequestId = selectedThreadUi?.activeRequestId;
  const isModelReady = !modelError && Boolean(selectedModel);
  const isReasoningReady =
    !reasoningError && (availableReasoningOptions.length === 0 || Boolean(selectedReasoningEffort));
  const hasSelectedThread = Boolean(snapshot.selectedThread ?? snapshot.selectedSpec);
  const hasDraftInput =
    Boolean(chatDraft.trim()) ||
    imageAttachments.length > 0 ||
    fileAttachments.length > 0;
  const canSend =
    hasDraftInput &&
    isLoggedIn &&
    (isStreaming ? hasSelectedThread : isModelReady && isReasoningReady);

  useEffect(() => {
    if (!isStreaming) {
      setIsStreamingSubmitPending(false);
    }
  }, [isStreaming]);

  const composerPlaceholder = !isLoggedIn && authState === "checking" && !modelError
    ? "Connecting…"
    : !isLoggedIn && !modelError
      ? "Messaging is unavailable."
    : isStreaming
      ? `Type a follow-up while ${appName} works...`
      : snapshot.codexModelState.fetchError
        ? "Refresh model list to continue chatting..."
      : snapshot.codexModelState.selectionError
        ? "Select an available model to continue chatting..."
      : snapshot.codexModelState.reasoningError
        ? "Select an available reasoning level to continue chatting..."
      : !selectedModel
        ? "Select a model to start chatting..."
      : availableReasoningOptions.length > 0 && !selectedReasoningEffort
        ? "Select a reasoning level to start chatting..."
      : !hasSelectedThread
                    ? "Ask a question, plan a change, or start building…"
                    : "Message…";

  const chatMessages = snapshot.selectedThreadUi?.chatMessages ?? snapshot.selectedSpecUi?.chatMessages ?? [];
  const visibleChatMessages = useMemo(
    () => chatMessages.filter((message) => !isPlaceholderStreamingMessage(message)),
    [chatMessages]
  );

  const setChatModel = async (model: string): Promise<void> => {
    const selectedThreadId = resolveSelectedThreadId(snapshot);
    if (!snapshot.selectedWorkspaceId || !selectedThreadId) {
      return;
    }
    try {
      updateSnapshot(
        await host.setChatModel({
          workspaceId: snapshot.selectedWorkspaceId,
          specId: selectedThreadId,
          model
        })
      );
    } catch (error) {
      setStreamActionError(errorMessage(error));
    }
  };

  const setChatReasoning = async (reasoningEffort: string): Promise<void> => {
    const selectedThreadId = resolveSelectedThreadId(snapshot);
    if (!snapshot.selectedWorkspaceId || !selectedThreadId) {
      return;
    }
    try {
      updateSnapshot(
        await host.setChatReasoning({
          workspaceId: snapshot.selectedWorkspaceId,
          specId: selectedThreadId,
          reasoningEffort
        })
      );
    } catch (error) {
      setStreamActionError(errorMessage(error));
    }
  };

  const setServiceTier = async (serviceTier: CodexServiceTier): Promise<void> => {
    const selectedThreadId = resolveSelectedThreadId(snapshot);
    if (!snapshot.selectedWorkspaceId || !selectedThreadId) {
      return;
    }
    try {
      updateSnapshot(
        await host.setServiceTier({
          workspaceId: snapshot.selectedWorkspaceId,
          specId: selectedThreadId,
          serviceTier
        })
      );
    } catch (error) {
      setStreamActionError(errorMessage(error));
    }
  };

  const setApprovalMode = async (approvalMode: CodexApprovalMode): Promise<void> => {
    const selectedThreadId = resolveSelectedThreadId(snapshot);
    if (!snapshot.selectedWorkspaceId || !selectedThreadId) {
      return;
    }
    try {
      updateSnapshot(
        await host.setApprovalMode({
          workspaceId: snapshot.selectedWorkspaceId,
          specId: selectedThreadId,
          approvalMode
        })
      );
    } catch (error) {
      setStreamActionError(errorMessage(error));
    }
  };

  const sendChat = async ({
    initialExecution,
    draft,
    images,
    files = [],
    skills,
    initialChatModel,
    initialReasoningEffort,
    initialServiceTier,
    initialApprovalMode,
  }: ChatSubmitRequest): Promise<AppSnapshot | void> => {
    const originalDraft = draft;
    const trimmed = originalDraft.trim();
    const pendingImages = [...images];
    const pendingFiles = [...files];
    const fileUploads = toChatFileUploads(pendingFiles);
    if (!trimmed && pendingImages.length === 0 && pendingFiles.length === 0) {
      return;
    }
    setStreamActionError(undefined);
    const submittedFrom = composerDraft.key;
    const takeSubmission = (): void => {
      composerDraft.update(submittedFrom, (current) => ({
        text: withoutSubmittedDraft(current.text, originalDraft),
        images: current.images.filter((image) => !pendingImages.includes(image)),
        files: current.files.filter((file) => !pendingFiles.includes(file))
      }));
    };
    const returnSubmission = (): void => {
      composerDraft.update(submittedFrom, (current) => ({
        text: [originalDraft, current.text].filter(Boolean).join("\n\n"),
        images: [...pendingImages.filter((image) => !current.images.includes(image)), ...current.images],
        files: [...pendingFiles.filter((file) => !current.files.includes(file)), ...current.files]
      }));
    };
    if (isStreaming) {
      if (!activeRequestId) {
        setStreamActionError("The active turn is no longer available.");
        return;
      }
      setIsStreamingSubmitPending(true);
      takeSubmission();
      try {
        const steeredThreadId = resolveSelectedThreadId(snapshot);
        const next = await host.steerMessage({
          requestId: activeRequestId,
          ...(snapshot.selectedWorkspaceId && steeredThreadId ? { workspaceId: snapshot.selectedWorkspaceId, threadId: steeredThreadId } : {}),
          message: trimmed,
          images: pendingImages,
          ...(fileUploads.length ? { files: fileUploads } : {}),
          ...(skills?.length ? { skills } : {})
        });
        updateSnapshot(next);
        setIsStreamingSubmitPending(false);
        return next;
      } catch (error) {
        setIsStreamingSubmitPending(false);
        const message = error instanceof Error ? error.message : "Failed to send steering guidance.";
        returnSubmission();
        setStreamActionError(message);
      }
      return;
    }
    const submittedFromThreadId = resolveSelectedThreadId(snapshot);
    takeSubmission();
    try {
      const next = await host.sendMessage({
        initialExecution,
        message: trimmed,
        ...(snapshot.selectedWorkspaceId ? { workspaceId: snapshot.selectedWorkspaceId } : {}),
        ...(snapshot.selectedWorkspaceId && submittedFromThreadId ? { threadId: submittedFromThreadId } : {}),
        images: pendingImages,
        ...(fileUploads.length ? { files: fileUploads } : {}),
        ...(skills?.length ? { skills } : {}),
        ...(initialChatModel ? { initialChatModel } : {}),
        ...(initialReasoningEffort ? { initialReasoningEffort } : {}),
        ...(initialServiceTier ? { initialServiceTier } : {}),
        ...(initialApprovalMode ? { initialApprovalMode } : {})
      });
      updateSnapshot(next);
      return next;
    } catch (error) {
      returnSubmission();
      if (!submittedFromThreadId) {
        throw error;
      }
      setStreamActionError(errorMessage(error));
    }
  };

  const cancelStream = async (): Promise<void> => {
    try {
      updateSnapshot(await host.cancelStream());
    } catch (error) {
      setStreamActionError(errorMessage(error));
    }
  };

  return {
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
    isModelRefreshing: snapshot.codexModelState.isRefreshing,
    isStreamingSubmitPending,
    isLoggedIn,
    visibleChatMessages,
    imageAttachments,
    fileAttachments,
    setChatDraft: (value) => {
      setStreamActionError(undefined);
      setChatDraft(value);
    },
    setImageAttachments: (value) => {
      setStreamActionError(undefined);
      setImageAttachments(value);
    },
    setFileAttachments: (value) => {
      setStreamActionError(undefined);
      setFileAttachments(value);
    },

    setChatModel,
    setChatReasoning,
    setServiceTier,
    setApprovalMode,
    sendChat,
    cancelStream,
  };
}

function withoutSubmittedDraft(current: string, submitted: string): string {
  if (!submitted) {
    return current;
  }
  if (current === submitted) {
    return "";
  }
  return current.startsWith(submitted) ? current.slice(submitted.length).trimStart() : current;
}
