import { useThreadHost } from "../../host.js";
import { useCallback, useEffect, useState } from "react";
import type { AppSnapshot, CodexApprovalMode, CodexModel, CodexServiceTier } from "../../shared/models.js";
import { pickReasoningEffortForModel } from "../../../models/codexModelSelection.js";
import type { CodexImageInput } from "../../../models/codexImages.js";
import type { ResolvedSkillMention } from "../../../models/codexSkills.js";
import { resolveSelectedThreadId } from "../../shared/snapshotUtils.js";
import type { ChatSubmitRequest } from "./useChatState.js";
import type { ComposerFileAttachment } from "./composerFiles.js";

type UseChatIntroFlowParams = {
  snapshot: AppSnapshot;
  availableModels: CodexModel[];
  selectedModel?: string;
  availableReasoningOptions: string[];
  selectedReasoningEffort?: string;
  selectedServiceTier?: CodexServiceTier;
  selectedApprovalMode?: CodexApprovalMode;
  setChatModel: (model: string) => Promise<void>;
  setChatReasoning: (reasoningEffort: string) => Promise<void>;
  setServiceTier: (serviceTier: CodexServiceTier) => Promise<void>;
  setApprovalMode: (approvalMode: CodexApprovalMode) => Promise<void>;
  sendChat: (request: ChatSubmitRequest) => Promise<AppSnapshot | void>;
  updateSnapshot: (next: AppSnapshot) => void;
};

type UseChatIntroFlowResult = {
  execution: "local" | "remote" | "retired";
  hasWorkspaces: boolean;
  hasSelectedWorkspace: boolean;
  showIntro: boolean;
  introWorkspaceSelectorOpen: boolean;
  introMessage?: string;
  introError?: ChatIntroError;
  hasPendingIntroModelSelection: boolean;
  hasPendingIntroReasoningSelection: boolean;
  effectiveModelId?: string;
  effectiveReasoningOptions: string[];
  effectiveReasoningEffort?: string;
  effectiveServiceTier?: CodexServiceTier;
  effectiveApprovalMode?: CodexApprovalMode;
  selectWorkspace: (workspaceId: string) => Promise<void>;
  createWorkspaceInline: () => Promise<void>;
  handleAddWorkspace: () => void;
  handleComposerSubmit: (request: ChatSubmitRequest) => Promise<void>;
  handleModelChange: (nextModel: string) => Promise<void>;
  handleReasoningChange: (nextEffort: string) => void;
  handleServiceTierChange: (nextServiceTier: CodexServiceTier) => void;
  handleApprovalModeChange: (nextApprovalMode: CodexApprovalMode) => void;
};

export interface ChatIntroError {
  message: string;
  details?: string;
  code?: string;
}

export function useChatIntroFlow({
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
}: UseChatIntroFlowParams): UseChatIntroFlowResult {
  const host = useThreadHost();
  const [introWorkspaceSelectorOpen, setIntroWorkspaceSelectorOpen] = useState(false);
  const [introMessage, setIntroMessage] = useState<string>();
  const [introError, setIntroError] = useState<ChatIntroError>();
  const [pendingIntroAction, setPendingIntroAction] = useState<"chatSubmit">();
  const [pendingChatSubmission, setPendingChatSubmission] = useState<{
    message: string;
    images: CodexImageInput[];
    files: ComposerFileAttachment[];
    skills?: ResolvedSkillMention[];
  }>();
  const [pendingModelId, setPendingModelId] = useState<string>();
  const [pendingReasoningEffort, setPendingReasoningEffort] = useState<string>();
  const [pendingServiceTier, setPendingServiceTier] = useState<CodexServiceTier>();
  const [pendingApprovalMode, setPendingApprovalMode] = useState<CodexApprovalMode>();

  const hasWorkspaces = snapshot.workspaces.length > 0;
  const hasSelectedWorkspace = Boolean(snapshot.selectedWorkspaceId);
  const chatMessages = snapshot.selectedThreadUi?.chatMessages ?? snapshot.selectedSpecUi?.chatMessages ?? [];

  const showIntro = !snapshot.selectedThread && !snapshot.selectedSpec && (chatMessages.length === 0 || !hasWorkspaces);
  const pendingModel = pendingModelId
    ? availableModels.find((model) => model.id === pendingModelId)
    : undefined;
  const hasSelectedThread = Boolean(snapshot.selectedThread ?? snapshot.selectedSpec);
  const hasPendingIntroModelSelection = !hasSelectedThread && Boolean(pendingModelId);
  const hasPendingIntroReasoningSelection = !hasSelectedThread && Boolean(pendingReasoningEffort);
  const effectiveModelId = hasSelectedThread ? selectedModel : pendingModelId ?? selectedModel;
  const effectiveReasoningOptions = hasSelectedThread
    ? availableReasoningOptions
    : pendingModelId
      ? (pendingModel?.reasoningEfforts ?? [])
      : availableReasoningOptions;
  const effectiveReasoningEffort = hasSelectedThread
    ? selectedReasoningEffort
    : pendingModelId
      ? pickReasoningEffortForModel(pendingModel, pendingReasoningEffort)
      : pendingReasoningEffort && effectiveReasoningOptions.includes(pendingReasoningEffort)
        ? pendingReasoningEffort
        : selectedReasoningEffort;
  const effectiveServiceTier = hasSelectedThread
    ? selectedServiceTier
    : pendingServiceTier ?? selectedServiceTier;
  const effectiveApprovalMode = hasSelectedThread
    ? selectedApprovalMode
    : pendingApprovalMode ?? selectedApprovalMode;

  useEffect(() => {
    if (hasSelectedThread) {
      setIntroWorkspaceSelectorOpen(false);
      setPendingIntroAction(undefined);
      setPendingChatSubmission(undefined);
      setPendingModelId(undefined);
      setPendingReasoningEffort(undefined);
      setPendingServiceTier(undefined);
      setPendingApprovalMode(undefined);
      setIntroMessage(undefined);
      setIntroError(undefined);
    }
  }, [hasSelectedThread]);

  const openWorkspaceSelector = useCallback(
    (message?: string, pendingAction?: "chatSubmit"): void => {
      setIntroMessage(message);
      setIntroError(undefined);
      setIntroWorkspaceSelectorOpen(true);
      setPendingIntroAction(pendingAction);
    },
    []
  );

  const sendFirstThreadFromIntro = useCallback(
    async (
      args: {
        message: string;
        images: CodexImageInput[];
        files: ComposerFileAttachment[];
        skills?: ResolvedSkillMention[];
      }
    ): Promise<void> => {
      try {
        setIntroError(undefined);
        const created = await sendChat({
          draft: args.message,
          images: args.images,
          ...(args.files.length > 0 ? { files: args.files } : {}),
          skills: args.skills,
          ...(pendingModelId ? { initialChatModel: pendingModelId } : {}),
          ...(effectiveReasoningEffort ? { initialReasoningEffort: effectiveReasoningEffort } : {}),
          ...(pendingServiceTier ? { initialServiceTier: pendingServiceTier } : {}),
          ...(pendingApprovalMode ? { initialApprovalMode: pendingApprovalMode } : {})
        });
        if (!created || !resolveSelectedThreadId(created)) {
          setIntroError({ message: "Failed to start the new thread. Please try again." });
          return;
        }
        setPendingModelId(undefined);
        setPendingReasoningEffort(undefined);
        setPendingServiceTier(undefined);
        setPendingApprovalMode(undefined);
        setIntroWorkspaceSelectorOpen(false);
        setIntroMessage(undefined);
      } catch (error) {
        setIntroError(toChatIntroError(error));
      }
    },
    [
      effectiveReasoningEffort,
      pendingModelId,
      pendingApprovalMode,
      pendingServiceTier,
      sendChat,
    ],
  );

  const runPendingIntroAction = useCallback(
    async (): Promise<void> => {
      const pendingAction = pendingIntroAction;
      const pendingSubmission = pendingChatSubmission;
      setPendingIntroAction(undefined);
      setPendingChatSubmission(undefined);
      if (pendingAction === "chatSubmit" && pendingSubmission) {
        await sendFirstThreadFromIntro(
          {
            message: pendingSubmission.message,
            images: pendingSubmission.images,
            files: pendingSubmission.files,
            skills: pendingSubmission.skills,
          }
        );
      }
    },
    [pendingChatSubmission, pendingIntroAction, sendFirstThreadFromIntro]
  );

  const selectWorkspace = async (workspaceId: string): Promise<void> => {
    try {
      updateSnapshot(await host.selectWorkspace(workspaceId));
      setIntroWorkspaceSelectorOpen(false);
      setIntroMessage(undefined);
      await runPendingIntroAction();
    } catch (error) {
      setIntroError(toChatIntroError(error));
    }
  };

  const createWorkspaceInline = useCallback(async (): Promise<void> => {
    try {
      setIntroError(undefined);
      const next = await host.addWorkspace?.();
      if (!next) return;
      updateSnapshot(next);
      setIntroWorkspaceSelectorOpen(false);
      setIntroMessage(undefined);
      if (next.selectedWorkspaceId) {
        await runPendingIntroAction();
      }
    } catch (error) {
      setIntroError(toChatIntroError(error));
    }
  }, [host, runPendingIntroAction, updateSnapshot]);

  useEffect(() => {
    if (!hasSelectedWorkspace && introWorkspaceSelectorOpen) {
      setIntroMessage(
        "Select a workspace to start this thread."
      );
    }
  }, [hasSelectedWorkspace, introWorkspaceSelectorOpen]);

  const handleAddWorkspace = useCallback((): void => {
    void createWorkspaceInline();
  }, [createWorkspaceInline]);

  const handleComposerSubmit = async ({
    draft,
    images,
    files = [],
    skills,
  }: ChatSubmitRequest): Promise<void> => {
    const trimmed = draft.trim();
    const hasAttachments = images.length > 0 || files.length > 0;
    if (!hasSelectedThread) {
      if (!trimmed && !hasAttachments) {
        return;
      }
      const pendingSubmission = {
        message: draft,
        images: [...images],
        files: [...files],
        skills,
      };
      if (!snapshot.selectedWorkspaceId) {
        setPendingChatSubmission(pendingSubmission);
        openWorkspaceSelector(
          "Choose a workspace to start this thread.",
          "chatSubmit"
        );
        return;
      }
      await sendFirstThreadFromIntro(pendingSubmission);
      return;
    }
    await sendChat({
      draft,
      images,
      ...(files.length > 0 ? { files } : {}),
      skills
    });
  };

  const handleModelChange = useCallback(
    async (nextModel: string): Promise<void> => {
      if (hasSelectedThread) {
        await setChatModel(nextModel);
        return;
      }
      const nextReasoningOptions = availableModels.find((model) => model.id === nextModel)?.reasoningEfforts ?? [];
      const nextReasoningEffort =
        pendingReasoningEffort && nextReasoningOptions.includes(pendingReasoningEffort)
          ? pendingReasoningEffort
          : undefined;
      setPendingModelId(nextModel);
      setPendingReasoningEffort(nextReasoningEffort);
    },
    [availableModels, hasSelectedThread, pendingReasoningEffort, setChatModel]
  );

  const handleReasoningChange = useCallback(
    (nextEffort: string): void => {
      if (hasSelectedThread) {
        void setChatReasoning(nextEffort);
        return;
      }
      setPendingReasoningEffort(nextEffort);
    },
    [hasSelectedThread, setChatReasoning]
  );

  const handleServiceTierChange = useCallback(
    (nextServiceTier: CodexServiceTier): void => {
      if (hasSelectedThread) {
        void setServiceTier(nextServiceTier);
        return;
      }
      setPendingServiceTier(nextServiceTier);
    },
    [hasSelectedThread, setServiceTier]
  );

  const handleApprovalModeChange = useCallback(
    (nextApprovalMode: CodexApprovalMode): void => {
      if (hasSelectedThread) {
        void setApprovalMode(nextApprovalMode);
        return;
      }
      setPendingApprovalMode(nextApprovalMode);
    },
    [hasSelectedThread, setApprovalMode]
  );

  return {
    execution: hasSelectedThread ? snapshot.selectedThread?.execution ?? "local" : "local",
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
  };
}

function toChatIntroError(error: unknown): ChatIntroError {
  return {
    message: error instanceof Error ? error.message : String(error)
  };
}
