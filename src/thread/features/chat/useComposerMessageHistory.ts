import { useCallback, useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from "react";

export function useComposerMessageHistory({
  messageHistory,
  messageHistoryScopeKey,
  previousMessageHistoryScopeKeyRef,
  chatDraft,
  onChatDraftChange,
  composerTextareaRef,
  syncSelectionFromTextarea,
  hardInputDisabled
}: {
  messageHistory: string[];
  messageHistoryScopeKey: string | undefined;
  previousMessageHistoryScopeKeyRef: RefObject<string | undefined>;
  chatDraft: string;
  onChatDraftChange: (value: string) => void;
  composerTextareaRef: RefObject<HTMLTextAreaElement | null>;
  syncSelectionFromTextarea: (textarea: HTMLTextAreaElement) => void;
  hardInputDisabled: boolean;
}) {
  const messageHistoryIndexRef = useRef<number | undefined>(undefined);
  const messageHistoryRestoreDraftRef = useRef("");

  const resetMessageHistoryBrowsing = useCallback((): void => {
    messageHistoryIndexRef.current = undefined;
    messageHistoryRestoreDraftRef.current = "";
  }, []);

  const applyMessageHistoryDraft = useCallback((nextDraft: string): void => {
    onChatDraftChange(nextDraft);
    queueMicrotask(() => {
      const textarea = composerTextareaRef.current;
      if (!textarea || textarea.disabled) {
        return;
      }
      textarea.focus();
      textarea.setSelectionRange(nextDraft.length, nextDraft.length);
      syncSelectionFromTextarea(textarea);
    });
  }, [composerTextareaRef, onChatDraftChange, syncSelectionFromTextarea]);

  useEffect(() => {
    if (previousMessageHistoryScopeKeyRef.current === messageHistoryScopeKey) {
      return;
    }
    previousMessageHistoryScopeKeyRef.current = messageHistoryScopeKey;
    if (messageHistoryIndexRef.current !== undefined) {
      applyMessageHistoryDraft(messageHistoryRestoreDraftRef.current);
    }
    resetMessageHistoryBrowsing();
  }, [applyMessageHistoryDraft, messageHistoryScopeKey, previousMessageHistoryScopeKeyRef, resetMessageHistoryBrowsing]);

  const handleMessageHistoryKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (
      event.nativeEvent.isComposing ||
      hardInputDisabled ||
      (event.key !== "ArrowUp" && event.key !== "ArrowDown")
    ) {
      return false;
    }

    if (messageHistory.length === 0) {
      if (messageHistoryIndexRef.current !== undefined) {
        applyMessageHistoryDraft(messageHistoryRestoreDraftRef.current);
      }
      resetMessageHistoryBrowsing();
      return false;
    }

    const activeIndex = messageHistoryIndexRef.current;
    if (activeIndex === undefined) {
      if (event.key !== "ArrowUp" || chatDraft.length > 0) {
        return false;
      }

      const nextIndex = messageHistory.length - 1;
      messageHistoryRestoreDraftRef.current = chatDraft;
      messageHistoryIndexRef.current = nextIndex;
      applyMessageHistoryDraft(messageHistory[nextIndex] ?? "");
      event.preventDefault();
      return true;
    }

    event.preventDefault();
    const clampedIndex = Math.min(activeIndex, messageHistory.length - 1);
    if (event.key === "ArrowUp") {
      const nextIndex = Math.max(0, clampedIndex - 1);
      messageHistoryIndexRef.current = nextIndex;
      if (nextIndex !== clampedIndex) {
        applyMessageHistoryDraft(messageHistory[nextIndex] ?? "");
      }
      return true;
    }

    if (clampedIndex >= messageHistory.length - 1) {
      const restoreDraft = messageHistoryRestoreDraftRef.current;
      resetMessageHistoryBrowsing();
      applyMessageHistoryDraft(restoreDraft);
      return true;
    }

    const nextIndex = clampedIndex + 1;
    messageHistoryIndexRef.current = nextIndex;
    applyMessageHistoryDraft(messageHistory[nextIndex] ?? "");
    return true;
  };

  return { resetMessageHistoryBrowsing, handleMessageHistoryKeyDown };
}
