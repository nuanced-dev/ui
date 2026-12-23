import { useComposerOptions } from "../../../host.js";
import { keyboardResize } from "../../../lib/keyboardResize.js";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactElement,
  type RefObject,
  type SetStateAction
} from "react";
import type { CodexImageInput } from "../../../../models/codexImages.js";
import { visibleCodexModels } from "../../../../models/codexModelSelection.js";
import { chatFileModelError } from "../../../../models/remoteHost/chatFiles.js";
import {
  CODEX_SERVICE_TIER_OPTIONS,
  isCodexServiceTierSupported,
  type CodexApprovalMode,
  type CodexModel,
  type CodexServiceTier
} from "../../../shared/models.js";
import type { CodexSkillSummary, ResolvedSkillMention } from "../../../../models/codexSkills.js";
import {
  findCodexSkillTokens,
  getCodexSkillMentionName,
  replaceActiveCodexSkillToken,
  resolveExactSkillMentions
} from "../../../../models/codexSkills.js";
import type { ChatSubmitRequest } from "../useChatState.js";
import { Button } from "../../../components/ui/button.js";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel
} from "../../../components/ui/dropdown-menu.js";
import {
  PlusIcon,
  SendUpIcon,
  StopFilledIcon
} from "../../../components/ui/icons.js";
import { RunningSpinner } from "../../../components/ui/RunningSpinner.js";
import { nextComposerModelId } from "../composerUtils.js";
import { useComposerIdPrefix } from "../chatElementIds.js";
import { ComposerSettingsMenus } from "./ComposerSettingsMenus.js";
import { editComposerRange } from "../composerEditing.js";
import { ComposerSkillPills } from "./ComposerSkillPills.js";
import { ImageLightbox } from "./ImageLightbox.js";
import { isFileTransferItem, type ComposerFileAttachment } from "../composerFiles.js";
import {
  COMPOSER_TEXTAREA_MIN_HEIGHT,
  composerTextareaMaxHeight,
  useComposerTextareaHeight
} from "../useComposerTextareaHeight.js";
import { useComposerMessageHistory } from "../useComposerMessageHistory.js";
import { useComposerSkills } from "../useComposerSkills.js";
import { useComposerAttachmentInput } from "../useComposerAttachmentInput.js";
import { ComposerNotices } from "./ComposerNotices.js";
import { ComposerAttachmentStrip } from "./ComposerAttachmentStrip.js";
import { ComposerSkillPicker } from "./ComposerSkillPicker.js";
import { focusComposer, type HomeViewOptions } from "../homeView.js";

export type ChatComposerProps = {
  idPrefix?: string;
  activeWork?: ReactElement;
  chatDraft: string;
  onChatDraftChange: (value: string) => void;
  imageAttachments: CodexImageInput[];
  onImageAttachmentsChange: Dispatch<SetStateAction<CodexImageInput[]>>;
  fileAttachments: ComposerFileAttachment[];
  onFileAttachmentsChange: Dispatch<SetStateAction<ComposerFileAttachment[]>>;
  messageHistory?: string[];
  messageHistoryScopeKey?: string;
  composerPlaceholder: string;
  composerError?: string;
  effectiveModelId?: string;

  availableModels: CodexModel[];
  hiddenModelIds?: readonly string[];
  effectiveReasoningEffort?: string;
  effectiveReasoningOptions: string[];
  selectedServiceTier?: CodexServiceTier;
  selectedApprovalMode?: CodexApprovalMode;
  execution?: "local" | "remote" | "retired";
  canEditModelSelection: boolean;

  canEditReasoningSelection: boolean;
  canEditServiceTierSelection: boolean;
  canEditApprovalModeSelection?: boolean;
  isModelRefreshing: boolean;
  isLoggedIn: boolean;
  hasSelectedWorkspace: boolean;
  skillCatalogCwd?: string;
  skillCatalogScope?: string;
  canSend: boolean;
  isStreaming: boolean;
  isSubmitPending: boolean;
  isInputLocked: boolean;
  onAnswerQuestion?: () => void;
  onModelChange: (modelId: string) => void | Promise<void>;

  onReasoningChange: (reasoningEffort: string) => void;
  onServiceTierChange: (serviceTier: CodexServiceTier) => void;
  onApprovalModeChange?: (approvalMode: CodexApprovalMode) => void;
  onSubmit: (request: ChatSubmitRequest) => Promise<void>;
  onCancelStream: () => void;
  stopLabel?: string;
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
  groupRef?: RefObject<HTMLDivElement | null>;
  preserveFocus?: boolean;
  onFocusChange?: HomeViewOptions["onComposerFocusChange"];
};

function hasEnterShortcutModifier(event: ReactKeyboardEvent<HTMLTextAreaElement>): boolean {
  return event.metaKey || event.ctrlKey;
}

export function ChatComposer({
  idPrefix: prefix,
  activeWork,
  chatDraft,
  onChatDraftChange,
  imageAttachments,
  onImageAttachmentsChange,
  fileAttachments,
  onFileAttachmentsChange,
  messageHistory = [],
  messageHistoryScopeKey,
  composerPlaceholder,
  composerError,
  effectiveModelId,

  availableModels,
  hiddenModelIds,
  effectiveReasoningEffort,
  effectiveReasoningOptions,
  selectedServiceTier,
  selectedApprovalMode,
  execution,
  canEditModelSelection,

  canEditReasoningSelection,
  canEditServiceTierSelection,
  canEditApprovalModeSelection = true,
  isModelRefreshing,
  isLoggedIn,
  hasSelectedWorkspace,
  skillCatalogCwd: cwd,
  skillCatalogScope,
  canSend: sendEnabled,
  isStreaming,
  isSubmitPending,
  isInputLocked,
  onAnswerQuestion,
  onModelChange,

  onReasoningChange,
  onServiceTierChange,
  onApprovalModeChange,
  onSubmit,
  onCancelStream,
  stopLabel,
  textareaRef,
  groupRef,
  preserveFocus,
  onFocusChange,
}: ChatComposerProps): ReactElement {
  const options = useComposerOptions();
  const canSend = sendEnabled && !onAnswerQuestion;
  const skillCatalogCwd = options.skills === false ? undefined : cwd;
  const canAttach = options.attachments !== false;
  const lockedDuringRun = isStreaming && options.allowFollowUp === false;
  const [isDraggingImage, setIsDraggingImage] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [imageAttachmentError, setImageAttachmentError] = useState<string>();
  const [skillSubmitNotice, setSkillSubmitNotice] = useState<string>();
  const [isResolvingSkills, setIsResolvingSkills] = useState(false);
  const [isSubmitInFlight, setIsSubmitInFlight] = useState(false);
  const [isReadingAttachments, setIsReadingAttachments] = useState(false);
  const [submitFocusRestoreRequestId, setSubmitFocusRestoreRequestId] = useState(0);
  const [selectedImage, setSelectedImage] = useState<CodexImageInput | undefined>();
  const [selection, setSelection] = useState({ start: 0, end: 0 });
  const composerRootRef = useRef<HTMLDivElement>(null);
  const internalTextareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const isResolvingSkillsRef = useRef(false);
  const isSubmitInFlightRef = useRef(false);
  const isReadingAttachmentsRef = useRef(false);
  const shouldRestoreFocusAfterSubmitRef = useRef(false);
  const previousMessageHistoryScopeKeyRef = useRef(messageHistoryScopeKey);
  const modelChangeRef = useRef<{ scopeKey: string | undefined; latestModelId: string }>(undefined);
  const onModelChangeRef = useRef(onModelChange);
  onModelChangeRef.current = onModelChange;
  const skillPickerListId = useId();
  const skillPillsDescriptionId = useId();
  const composerTextareaRef = textareaRef ?? internalTextareaRef;
  const idPrefix = useComposerIdPrefix(composerTextareaRef, prefix ?? options.idPrefix);
  const inputId = `${idPrefix}-composer-input`;
  const internalGroupRef = useRef<HTMLDivElement>(null);
  const composerGroupRef = groupRef ?? internalGroupRef;
  const inputFocused = useRef(false);
  const {
    composerTextareaHeight,
    setComposerTextareaHeight,
    isComposerResizing,
    onComposerResizeStart,
    resetComposerTextareaHeight
  } = useComposerTextareaHeight(composerTextareaRef);
  const hardInputDisabled = lockedDuringRun || !isLoggedIn || !hasSelectedWorkspace || isInputLocked;
  const placeholder = (isStreaming ? options.runningPlaceholder : options.placeholder) ?? composerPlaceholder;
  const namedGroup = hardInputDisabled && Boolean(groupRef || preserveFocus);
  useLayoutEffect(() => {
    if (!preserveFocus) return;
    const field = composerTextareaRef.current;
    const group = composerGroupRef.current;
    if (!field || !group) return;
    const { activeElement, body } = field.ownerDocument;
    // Disabling a focused textarea may move focus to the body during the commit.
    if (hardInputDisabled && inputFocused.current && (activeElement === field || activeElement === body)) {
      focusComposer(field, group);
    } else if (!hardInputDisabled && activeElement === group) {
      focusComposer(field, group);
    }
  }, [composerGroupRef, composerTextareaRef, hardInputDisabled, preserveFocus]);
  const submitLocked = isSubmitPending || isResolvingSkills || isSubmitInFlight || isReadingAttachments;
  const attachmentInteractionsLocked = !canAttach || hardInputDisabled || submitLocked;
  const modalities = availableModels.find(model => model.id === effectiveModelId)?.inputModalities;
  const fileModelError = !canAttach && (imageAttachments.length || fileAttachments.length)
    ? "Remove attachments to send in this thread."
    : fileAttachments
    .map((file) => chatFileModelError(file.kind, file.name, modalities))
    .find(Boolean);
  const cycleModels = useMemo(
    () => visibleCodexModels(availableModels, hiddenModelIds),
    [availableModels, hiddenModelIds]
  );
  const menuModels = useMemo(
    () => availableModels.filter((model) => cycleModels.includes(model) || model.id === effectiveModelId),
    [availableModels, cycleModels, effectiveModelId]
  );
  const serviceTierOptions = CODEX_SERVICE_TIER_OPTIONS
    .map(([tier]) => tier)
    .filter((tier) => isCodexServiceTierSupported(effectiveModelId, tier, availableModels));

  const modelSelectionDisabled = (options.settings !== undefined && !options.settings.includes("model")) || !canEditModelSelection || isModelRefreshing || availableModels.length === 0;
  const reasoningSelectionDisabled = !canEditReasoningSelection || isModelRefreshing;
  const serviceTierSelectionDisabled = !canEditServiceTierSelection;
  const approvalModeSelectionDisabled = !canEditApprovalModeSelection;

  const handleComposerFocusCapture = (event: ReactFocusEvent<HTMLDivElement>): void => {
    inputFocused.current = event.target.isSameNode(composerTextareaRef.current);
    onFocusChange?.(inputFocused.current ? "input" : event.target === event.currentTarget ? "group" : "control", messageHistoryScopeKey ?? "");
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
      return;
    }
    setIsFocused(true);
  };
  const requestModelChange = useCallback((modelId: string): void => {
    const scopeKey = previousMessageHistoryScopeKeyRef.current;
    const pending = modelChangeRef.current;
    if (pending && pending.scopeKey === scopeKey) {
      pending.latestModelId = modelId;
      return;
    }
    const request = { scopeKey, latestModelId: modelId };
    modelChangeRef.current = request;
    void (async () => {
      try {
        let sentModelId: string | undefined;
        while (
          request.latestModelId !== sentModelId &&
          modelChangeRef.current === request &&
          previousMessageHistoryScopeKeyRef.current === scopeKey
        ) {
          sentModelId = request.latestModelId;
          try {
            await onModelChangeRef.current(sentModelId);
          } catch (error) {
            if (request.latestModelId === sentModelId) {
              throw error;
            }
          }
        }
      } finally {
        if (modelChangeRef.current === request) {
          modelChangeRef.current = undefined;
        }
      }
    })();
  }, []);

  const syncSelectionFromTextarea = useCallback((textarea: HTMLTextAreaElement): void => {
    setSelection({
      start: textarea.selectionStart ?? 0,
      end: textarea.selectionEnd ?? 0
    });
  }, []);

  const syncSelectionFromCurrentTextarea = (): void => {
    const textarea = composerTextareaRef.current;
    if (!textarea) {
      return;
    }
    syncSelectionFromTextarea(textarea);
  };

  const { resetMessageHistoryBrowsing, handleMessageHistoryKeyDown } = useComposerMessageHistory({
    messageHistory,
    messageHistoryScopeKey,
    previousMessageHistoryScopeKeyRef,
    chatDraft,
    onChatDraftChange,
    composerTextareaRef,
    syncSelectionFromTextarea,
    hardInputDisabled
  });

  useEffect(() => {
    if (hardInputDisabled || submitLocked) {
      setIsDraggingImage(false);
    }
  }, [hardInputDisabled, submitLocked]);

  useEffect(() => {
    setSelection((current) => ({
      start: Math.min(current.start, chatDraft.length),
      end: Math.min(current.end, chatDraft.length)
    }));
  }, [chatDraft.length]);

  const {
    skillCatalog,
    activeSkillToken,
    filteredSkills,
    filteredSkillOptions,
    pickerVisible,
    skillPillTokens,
    skillPillsDescription,
    highlightedSkill,
    highlightedSkillOptionId,
    highlightedSkillIndex,
    setHighlightedSkillIndex,
    dismissedPickerTokenKey,
    setDismissedPickerTokenKey,
    skillCatalogErrorKey,
    showSkillCatalogError,
    setDismissedSkillErrorKey,
    resolveSkillsForSubmit,
    closeSkillPicker
  } = useComposerSkills({
    skillCatalogCwd,
    skillCatalogScope,
    skillPickerListId,
    isLoggedIn,
    hardInputDisabled,
    isResolvingSkills,
    chatDraft,
    selection,
    setSkillSubmitNotice
  });

  const clearImageAttachmentError = (): void => {
    setImageAttachmentError(undefined);
  };

  const clearSkillSubmitNotice = (): void => {
    setSkillSubmitNotice(undefined);
  };

  const handleImageAttachmentError = (error: unknown): void => {
    setImageAttachmentError(error instanceof Error ? error.message : "Failed to read attached file.");
  };

  const setResolvingSkillsState = (value: boolean): void => {
    isResolvingSkillsRef.current = value;
    setIsResolvingSkills(value);
  };

  const setSubmitInFlightState = (value: boolean): void => {
    isSubmitInFlightRef.current = value;
    setIsSubmitInFlight(value);
  };

  const setReadingAttachmentsState = (value: boolean): void => {
    isReadingAttachmentsRef.current = value;
    setIsReadingAttachments(value);
  };

  const shouldRestoreComposerFocusAfterSubmit = (): boolean => {
    if (preserveFocus) return false;
    const textarea = composerTextareaRef.current;
    const activeElement = textarea?.ownerDocument.activeElement ?? document.activeElement;
    if (!activeElement) {
      return false;
    }
    return activeElement === textarea || Boolean(composerRootRef.current?.contains(activeElement));
  };

  const requestComposerFocusRestoreAfterSubmit = (): void => {
    setSubmitFocusRestoreRequestId((current) => current + 1);
  };

  const restoreComposerFocusAfterSubmit = useCallback((): void => {
    const shouldRestore = shouldRestoreFocusAfterSubmitRef.current;
    shouldRestoreFocusAfterSubmitRef.current = false;
    if (!shouldRestore) {
      return;
    }

    const textarea = composerTextareaRef.current;
    if (!textarea || textarea.disabled) {
      return;
    }

    const activeElement = textarea.ownerDocument.activeElement;
    const canRestoreFocus =
      !activeElement ||
      activeElement === textarea.ownerDocument.body ||
      activeElement === textarea ||
      Boolean(composerRootRef.current?.contains(activeElement));
    if (!canRestoreFocus) {
      return;
    }

    textarea.focus();
    syncSelectionFromTextarea(textarea);
  }, [composerTextareaRef, syncSelectionFromTextarea]);

  useEffect(() => {
    if (submitFocusRestoreRequestId === 0 || isSubmitInFlight) {
      return;
    }
    restoreComposerFocusAfterSubmit();
  }, [isSubmitInFlight, restoreComposerFocusAfterSubmit, submitFocusRestoreRequestId]);

  const buildSubmitRequest = (args: {
    draft: string;
    images: CodexImageInput[];
    files: ComposerFileAttachment[];
    skills?: ResolvedSkillMention[];
  }): ChatSubmitRequest => {
    const request: ChatSubmitRequest = {
      draft: args.draft,
      images: args.images,
    };
    if (args.files.length > 0) {
      request.files = args.files;
    }
    if (args.skills && args.skills.length > 0) {
      request.skills = args.skills;
    }
    return request;
  };

  const submitRequest = (request: ChatSubmitRequest): void => {
    shouldRestoreFocusAfterSubmitRef.current = shouldRestoreComposerFocusAfterSubmit();
    setSubmitInFlightState(true);
    void Promise.resolve(onSubmit(request)).finally(() => {
      setSubmitInFlightState(false);
      requestComposerFocusRestoreAfterSubmit();
    });
  };

  const submitComposer = (): void => {
    if (
      hardInputDisabled || !canSend ||
      isSubmitPending ||
      isResolvingSkillsRef.current ||
      isSubmitInFlightRef.current ||
      isReadingAttachmentsRef.current ||
      fileModelError
    ) {
      return;
    }

    resetMessageHistoryBrowsing();
    clearImageAttachmentError();
    clearSkillSubmitNotice();
    const snapshotDraft = chatDraft;
    const snapshotImages = [...imageAttachments];
    const snapshotFiles = [...fileAttachments];
    const hasSkillTokens = findCodexSkillTokens(snapshotDraft).length > 0;
    if (!hasSkillTokens || !skillCatalogCwd || !isLoggedIn) {
      submitRequest(buildSubmitRequest({
        draft: snapshotDraft,
        images: snapshotImages,
        files: snapshotFiles,
      }));
      return;
    }

    if (skillCatalog.status === "error" && hasSkillTokens) {
      setSkillSubmitNotice("Sent without skill attachments because skills could not be loaded for this workspace.");
      submitRequest(buildSubmitRequest({
        draft: snapshotDraft,
        images: snapshotImages,
        files: snapshotFiles,
      }));
      return;
    }

    if (skillCatalog.status === "loaded") {
      const resolved = resolveExactSkillMentions(snapshotDraft, skillCatalog.skills);
      submitRequest(buildSubmitRequest({
        draft: snapshotDraft,
        images: snapshotImages,
        files: snapshotFiles,
        skills: resolved.length > 0 ? resolved : undefined,
      }));
      return;
    }

    setResolvingSkillsState(true);
    shouldRestoreFocusAfterSubmitRef.current = shouldRestoreComposerFocusAfterSubmit();
    void resolveSkillsForSubmit(snapshotDraft)
      .then((skills) => {
        setSubmitInFlightState(true);
        setResolvingSkillsState(false);
        return onSubmit(buildSubmitRequest({
          draft: snapshotDraft,
          images: snapshotImages,
          files: snapshotFiles,
          skills,
        }));
      })
      .finally(() => {
        setResolvingSkillsState(false);
        setSubmitInFlightState(false);
        requestComposerFocusRestoreAfterSubmit();
      });
  };

  const replaceDraftRange = (start: number, end: number, replacement: string): void => {
    resetMessageHistoryBrowsing();
    const textarea = composerTextareaRef.current;
    if (editComposerRange(textarea, start, end, replacement)) return;

    const caret = start + replacement.length;
    onChatDraftChange(`${chatDraft.slice(0, start)}${replacement}${chatDraft.slice(end)}`);
    queueMicrotask(() => {
      const currentTextarea = composerTextareaRef.current;
      if (!currentTextarea) {
        return;
      }
      currentTextarea.focus();
      currentTextarea.setSelectionRange(caret, caret);
      syncSelectionFromTextarea(currentTextarea);
    });
  };

  const selectSkill = (skill: CodexSkillSummary): void => {
    if (!activeSkillToken) {
      return;
    }

    const next = replaceActiveCodexSkillToken(chatDraft, activeSkillToken, getCodexSkillMentionName(skill));
    setDismissedPickerTokenKey(undefined);
    replaceDraftRange(
      activeSkillToken.start,
      activeSkillToken.end,
      next.value.slice(activeSkillToken.start, next.selectionStart)
    );
  };

  const handleSkillPillDeleteKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (
      event.nativeEvent.isComposing ||
      event.altKey ||
      event.metaKey ||
      event.ctrlKey ||
      (event.key !== "Backspace" && event.key !== "Delete")
    ) {
      return false;
    }

    const { selectionStart, selectionEnd } = event.currentTarget;
    if (selectionStart !== selectionEnd) {
      return false;
    }
    const pill = skillPillTokens.find((token) =>
      event.key === "Backspace" ? token.end === selectionStart : token.start === selectionStart
    );
    if (!pill) {
      return false;
    }

    event.preventDefault();
    replaceDraftRange(pill.start, pill.end, "");
    return true;
  };

  const { attachFiles, onDrop, onPaste } = useComposerAttachmentInput({
    composerTextareaRef,
    fileAttachments,
    onImageAttachmentsChange,
    onFileAttachmentsChange,
    setImageAttachmentError,
    setIsDraggingImage,
    setReadingAttachmentsState,
    clearImageAttachmentError,
    handleImageAttachmentError,
    attachmentInteractionsLocked,
    submitLocked
  });

  const openImageFilePicker = (): void => {
    fileInputRef.current?.click();
  };

  const hasImages = imageAttachments.length > 0;
  const hasFiles = fileAttachments.length > 0;
  const hasComposerInput = Boolean(chatDraft.trim()) || hasImages || hasFiles;
  const showStopAction = isStreaming && (Boolean(onAnswerQuestion) || isInputLocked || lockedDuringRun || !hasComposerInput) && !submitLocked;

  const handleModelCycleKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (
      event.key !== "Tab" ||
      !event.shiftKey ||
      event.altKey ||
      event.metaKey ||
      event.ctrlKey ||
      event.nativeEvent.isComposing ||
      pickerVisible ||
      modelSelectionDisabled
    ) {
      return false;
    }

    event.preventDefault();
    const pending = modelChangeRef.current?.scopeKey === messageHistoryScopeKey ? modelChangeRef.current : undefined;
    const nextModelId = nextComposerModelId(cycleModels, pending?.latestModelId ?? effectiveModelId);
    if (nextModelId) {
      requestModelChange(nextModelId);
    }
    return true;
  };

  const handleTextareaKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>): void => {
    if (onAnswerQuestion && event.key === "Enter" && !event.shiftKey && !event.altKey &&
      !hasEnterShortcutModifier(event) && !event.nativeEvent.isComposing) {
      event.preventDefault();
      onAnswerQuestion();
      return;
    }
    if (!event.nativeEvent.isComposing && pickerVisible && highlightedSkill) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setHighlightedSkillIndex((current) => (current + 1) % filteredSkills.length);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setHighlightedSkillIndex((current) => (current - 1 + filteredSkills.length) % filteredSkills.length);
        return;
      }
      if (event.key === "Enter" && !event.shiftKey && !hasEnterShortcutModifier(event)) {
        event.preventDefault();
        selectSkill(highlightedSkill);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        closeSkillPicker();
        return;
      }
    }

    if (
      handleSkillPillDeleteKeyDown(event) ||
      handleMessageHistoryKeyDown(event) ||
      handleModelCycleKeyDown(event)
    ) {
      return;
    }

    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !hasEnterShortcutModifier(event) &&
      !event.nativeEvent.isComposing &&
      canSend &&
      !fileModelError &&
      !hardInputDisabled &&
      !submitLocked
    ) {
      event.preventDefault();
      submitComposer();
    }
  };

  return (
    <div
      ref={composerRootRef}
      className="composer-wrap px-7 py-4 max-[1200px]:pr-[var(--gap-composer-tools)] max-[961px]:pl-4"
      onDragOver={(event) => {
        if (attachmentInteractionsLocked) {
          return;
        }
        const hasFileItem = Array.from(event.dataTransfer.items ?? []).some(isFileTransferItem);
        event.preventDefault();
        setIsDraggingImage(hasFileItem);
        if (hasFileItem) {
          clearImageAttachmentError();
        }
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setIsDraggingImage(false);
        }
      }}
      onDrop={onDrop}
    >
      {canAttach && <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          clearImageAttachmentError();
          attachFiles(files);
          event.target.value = "";
        }}
      />}
      {activeWork}
      <div
        ref={composerGroupRef}
        className="composer-shell mx-auto w-full max-w-[var(--chat-column-max-width)]"
        role={namedGroup ? "group" : undefined}
        aria-label={namedGroup ? placeholder || "Composer" : undefined}
        tabIndex={-1}
        data-dragging={isDraggingImage ? "true" : "false"}
        data-focused={isFocused ? "true" : "false"}
        onFocusCapture={handleComposerFocusCapture}
        onBlurCapture={(event) => {
          const field = composerTextareaRef.current;
          if (preserveFocus && field?.disabled && event.target.isSameNode(field) && !event.relatedTarget) return;
          inputFocused.current = false;
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            onFocusChange?.("outside", messageHistoryScopeKey ?? "");
            setIsFocused(false);
          }
        }}
      >
        <div
          className={`composer-height-resizer${isComposerResizing ? " is-resizing" : ""}`}
          onPointerDown={onComposerResizeStart}
          onDoubleClick={resetComposerTextareaHeight}
          tabIndex={0}
          onKeyDown={(event) => {
            const next = keyboardResize(event, {
              value: composerTextareaRef.current?.getBoundingClientRect().height || composerTextareaHeight || COMPOSER_TEXTAREA_MIN_HEIGHT,
              min: COMPOSER_TEXTAREA_MIN_HEIGHT, max: composerTextareaMaxHeight(window.innerHeight), increaseKey: "ArrowUp"
            });
            if (next !== undefined) setComposerTextareaHeight(next);
          }}
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize message input"
          aria-controls={inputId}
          aria-valuemin={COMPOSER_TEXTAREA_MIN_HEIGHT}
          aria-valuemax={typeof window === "undefined" ? undefined : composerTextareaMaxHeight(window.innerHeight)}
          aria-valuenow={composerTextareaHeight ?? COMPOSER_TEXTAREA_MIN_HEIGHT}
          data-testid="composer-height-resizer"
        />
        {options.destination && <div className="composer-destination">{options.destination}</div>}
        {onAnswerQuestion && (
          <Button type="button" variant="secondary" size="compact" className="composer-question" onClick={onAnswerQuestion}>
            Answer question to continue
          </Button>
        )}
        <ComposerNotices
          composerError={composerError}
          skillCatalogError={showSkillCatalogError ? skillCatalog.error : undefined}
          onDismissSkillCatalogError={() => setDismissedSkillErrorKey(skillCatalogErrorKey)}
          skillSubmitNotice={skillSubmitNotice}
          onDismissSkillSubmitNotice={clearSkillSubmitNotice}
          imageAttachmentError={imageAttachmentError}
          onDismissImageAttachmentError={clearImageAttachmentError}
          fileModelError={fileModelError}
          isDraggingImage={isDraggingImage}
        />
        {hasImages || hasFiles ? (
          <ComposerAttachmentStrip
            imageAttachments={imageAttachments}
            onImageAttachmentsChange={onImageAttachmentsChange}
            fileAttachments={fileAttachments}
            onFileAttachmentsChange={onFileAttachmentsChange}
            onOpenImage={setSelectedImage}
          />
        ) : null}
        <div className="relative">
          {skillPillTokens.length > 0 ? (
            <ComposerSkillPills text={chatDraft} tokens={skillPillTokens} textareaRef={composerTextareaRef} />
          ) : null}
          {skillPillsDescription ? (
            <span id={skillPillsDescriptionId} className="sr-only">{skillPillsDescription}</span>
          ) : null}
          <textarea
            id={inputId}
            ref={composerTextareaRef}
            value={chatDraft}
            aria-activedescendant={pickerVisible ? highlightedSkillOptionId : undefined}
            aria-autocomplete="list"
            aria-controls={pickerVisible ? skillPickerListId : undefined}
            aria-describedby={skillPillsDescription ? skillPillsDescriptionId : undefined}
            aria-expanded={pickerVisible}
            aria-haspopup="listbox"
            onChange={(event) => {
              resetMessageHistoryBrowsing();
              onChatDraftChange(event.target.value);
              syncSelectionFromTextarea(event.target);
              if (dismissedPickerTokenKey) {
                setDismissedPickerTokenKey(undefined);
              }
              if (skillSubmitNotice) {
                setSkillSubmitNotice(undefined);
              }
            }}
            onPaste={onPaste}
            onClick={syncSelectionFromCurrentTextarea}
            onKeyUp={syncSelectionFromCurrentTextarea}
            onSelect={syncSelectionFromCurrentTextarea}
            onFocus={syncSelectionFromCurrentTextarea}
            placeholder={placeholder}
            disabled={hardInputDisabled}
            className="composer-textarea"
            style={composerTextareaHeight === null ? undefined : { height: composerTextareaHeight }}
            onKeyDown={handleTextareaKeyDown}
          />
          {pickerVisible ? (
            <ComposerSkillPicker
              listId={skillPickerListId}
              label="Skills"
              options={filteredSkillOptions}
              highlightedIndex={highlightedSkillIndex}
              onHighlight={setHighlightedSkillIndex}
              onSelect={(index) => selectSkill(filteredSkills[index])}
            />
          ) : null}
        </div>
        <div className="composer-footer flex items-center gap-[var(--gap-group)] min-h-9 py-2 px-3">
          {execution === "remote" ? <span className="text-xs text-text-secondary">Remote</span>
            : execution === "retired" ? <span className="text-xs text-text-secondary" title="This thread ran on a remote execution service Nuanced no longer supports. Its conversation and captured changes stay readable; start a new thread to continue.">Remote (retired)</span> : null}
          <ComposerSettingsMenus
            idPrefix={idPrefix}
            composerRootRef={composerRootRef}
            textareaRef={composerTextareaRef}
            renderAttach={(ref) => (
              <DropdownMenu>
                <DropdownMenuTrigger
                  className="composer-dropdown-trigger composer-attach-trigger"
                  disabled={attachmentInteractionsLocked}
                  id={`${idPrefix}-attach-select`}
                  ref={ref}
                >
                  <span className="sr-only">Attach</span>
                  <PlusIcon className="size-3.5" />
                </DropdownMenuTrigger>
                <DropdownMenuContent aria-labelledby={`${idPrefix}-attach-select`} side="top" align="start">
                  <DropdownMenuLabel className="font-normal normal-case tracking-normal">Attach</DropdownMenuLabel>
                  <DropdownMenuItem onSelect={openImageFilePicker}>
                    Images or files
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            models={menuModels}
            modelId={effectiveModelId}
            reasoningOptions={effectiveReasoningOptions}
            reasoning={effectiveReasoningEffort}
            serviceTiers={serviceTierOptions}
            serviceTier={selectedServiceTier}
            approvalMode={selectedApprovalMode}
            disabled={{
              model: modelSelectionDisabled,
              reasoning: reasoningSelectionDisabled,
              speed: serviceTierSelectionDisabled,
              approval: approvalModeSelectionDisabled
            }}
            onModelChange={requestModelChange}
            onReasoningChange={onReasoningChange}
            onServiceTierChange={onServiceTierChange}
            onApprovalModeChange={onApprovalModeChange}
          />
          <div className="composer-actions">
            <Button
              variant="primary"
              type="button"
              size="icon"
              className={`composer-send${showStopAction ? " stop" : ""}`}
              onClick={() => {
                if (preserveFocus) focusComposer(composerTextareaRef.current, composerGroupRef.current);
                if (showStopAction) onCancelStream();
                else submitComposer();
              }}
              disabled={showStopAction ? false : hardInputDisabled || !canSend || Boolean(fileModelError) || submitLocked}
              data-testid={showStopAction ? "cancel-chat" : "send-chat"}
              aria-label={showStopAction ? stopLabel ?? "Stop" : "Send"}
              title={showStopAction ? stopLabel ?? "Stop" : "Send"}
            >
              {showStopAction ? (
                <span className="composer-stop-visual" aria-hidden="true">
                  <RunningSpinner size="button" tone="inverse" className="composer-stop-spinner" />
                  <StopFilledIcon className="composer-stop-icon size-3.5" />
                </span>
              ) : (
                <SendUpIcon className="size-3.5" />
              )}
            </Button>
          </div>
        </div>
      </div>

      <ImageLightbox image={selectedImage} onClose={() => setSelectedImage(undefined)} />
    </div>
  );
}
