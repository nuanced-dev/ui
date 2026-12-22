import { useEffect, useRef, type ClipboardEvent, type Dispatch, type DragEvent, type RefObject, type SetStateAction } from "react";
import type { CodexImageInput } from "../../../models/codexImages.js";
import {
  extractClipboardFiles,
  fileToAttachment,
  getFileTransferItems,
  readComposerFiles,
  sortComposerFiles,
  type ComposerFileAttachment
} from "./composerFiles.js";

export function useComposerAttachmentInput({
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
}: {
  composerTextareaRef: RefObject<HTMLTextAreaElement | null>;
  fileAttachments: ComposerFileAttachment[];
  onImageAttachmentsChange: Dispatch<SetStateAction<CodexImageInput[]>>;
  onFileAttachmentsChange: Dispatch<SetStateAction<ComposerFileAttachment[]>>;
  setImageAttachmentError: Dispatch<SetStateAction<string | undefined>>;
  setIsDraggingImage: Dispatch<SetStateAction<boolean>>;
  setReadingAttachmentsState: (value: boolean) => void;
  clearImageAttachmentError: () => void;
  handleImageAttachmentError: (error: unknown) => void;
  attachmentInteractionsLocked: boolean;
  submitLocked: boolean;
}) {
  const focusComposerAfterAttach = (): void => {
    queueMicrotask(() => composerTextareaRef.current?.focus());
  };

  const appendImageFiles = async (files: readonly File[]): Promise<void> => {
    if (attachmentInteractionsLocked || files.length === 0) {
      return;
    }
    const next = await Promise.all(files.map(fileToAttachment));
    onImageAttachmentsChange((previous) => [...previous, ...next]);
    focusComposerAfterAttach();
  };

  const appendOtherFiles = async (files: readonly File[], existingFileCount: number): Promise<void> => {
    if (attachmentInteractionsLocked || files.length === 0) {
      return;
    }
    const read = await readComposerFiles(files, existingFileCount);
    if (read.errors.length > 0) {
      setImageAttachmentError((current) => [current, ...read.errors].filter(Boolean).join(" "));
    }
    if (read.files.length > 0) {
      onFileAttachmentsChange((previous) => [...previous, ...read.files]);
    }
    focusComposerAfterAttach();
  };

  const attachFiles = (files: readonly File[]): void => {
    if (attachmentInteractionsLocked || files.length === 0) {
      return;
    }
    const sorted = sortComposerFiles(files);
    setImageAttachmentError(sorted.errors.length > 0 ? sorted.errors.join(" ") : undefined);
    if (sorted.imageFiles.length === 0 && sorted.otherFiles.length === 0) {
      return;
    }
    setReadingAttachmentsState(true);
    void Promise.all([
      appendImageFiles(sorted.imageFiles).catch(handleImageAttachmentError),
      appendOtherFiles(sorted.otherFiles, fileAttachments.length).catch(handleImageAttachmentError)
    ]).finally(() => setReadingAttachmentsState(false));
  };

  const onDrop = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    setIsDraggingImage(false);
    if (attachmentInteractionsLocked) {
      return;
    }
    clearImageAttachmentError();
    attachFiles(Array.from(event.dataTransfer.files));
  };

  const attachClipboardFileItems = (fileItems: DataTransferItem[]): void => {
    clearImageAttachmentError();
    try {
      attachFiles(extractClipboardFiles(fileItems));
    } catch (error) {
      handleImageAttachmentError(error);
    }
  };

  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>): void => {
    if (attachmentInteractionsLocked) {
      return;
    }

    const clipboardData = event.clipboardData;
    if (!clipboardData) {
      return;
    }

    const fileItems = getFileTransferItems(clipboardData.items);
    if (fileItems.length > 0) {
      if (submitLocked) {
        return;
      }
      event.preventDefault();
      attachClipboardFileItems(fileItems);
      return;
    }

  };

  const documentPasteHandlerRef = useRef<(event: globalThis.ClipboardEvent) => void>(() => undefined);
  documentPasteHandlerRef.current = (event) => {
    if (event.defaultPrevented || attachmentInteractionsLocked) {
      return;
    }
    const target = event.target;
    if (!(target instanceof Element) || !composerTextareaRef.current?.closest(".nuanced-thread-ui")?.contains(target)) return;
    if (
      target.closest("textarea, input, [contenteditable='true'], [contenteditable=''], [contenteditable='plaintext-only']")
    ) {
      return;
    }
    const clipboardData = event.clipboardData;
    if (!clipboardData) {
      return;
    }
    const fileItems = getFileTransferItems(clipboardData.items);
    if (fileItems.length === 0) {
      return;
    }
    event.preventDefault();
    attachClipboardFileItems(fileItems);
  };

  useEffect(() => {
    const listener = (event: globalThis.ClipboardEvent): void => documentPasteHandlerRef.current(event);
    document.addEventListener("paste", listener);
    return () => document.removeEventListener("paste", listener);
  }, []);

  return { attachFiles, onDrop, onPaste };
}
