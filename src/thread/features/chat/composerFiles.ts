import type { CodexImageInput } from "../../../models/codexImages.js";
import {
  chatImageSizeError,
  classifyChatFile,
  formatByteSize,
  isSupportedChatImageType,
  MAX_CHAT_FILE_BYTES,
  MAX_CHAT_FILES_PER_MESSAGE,
  type ChatFileKind,
  type ChatFileUpload
} from "../../../models/remoteHost/chatFiles.js";

export interface ComposerFileAttachment extends ChatFileUpload {
  id: string;
  size: number;
  kind: ChatFileKind;
}

export function sortComposerFiles(
  files: readonly File[]
): { imageFiles: File[]; otherFiles: File[]; errors: string[] } {
  const errors: string[] = [];
  const imageFiles: File[] = [];
  const otherFiles: File[] = [];
  for (const file of files) {
    if (isSupportedChatImageType(file.type)) {
      const tooLarge = chatImageSizeError(file.name, file.size);
      if (tooLarge) {
        errors.push(tooLarge);
      } else {
        imageFiles.push(file);
      }
    } else if (file.type.startsWith("image/") && file.type !== "image/svg+xml") {
      errors.push(`${file.name} can't be attached. Use a PNG, JPEG, GIF, or WebP image.`);
    } else if (file.size > MAX_CHAT_FILE_BYTES) {
      errors.push(`${file.name} is larger than the ${formatByteSize(MAX_CHAT_FILE_BYTES)} file limit.`);
    } else {
      otherFiles.push(file);
    }
  }
  return { imageFiles, otherFiles, errors };
}

export async function readComposerFiles(
  files: readonly File[],
  existingFileCount: number
): Promise<{ files: ComposerFileAttachment[]; errors: string[] }> {
  const room = Math.max(0, MAX_CHAT_FILES_PER_MESSAGE - existingFileCount);
  const readable: ComposerFileAttachment[] = [];
  const errors: string[] = [];
  for (const file of files) {
    if (readable.length >= room) {
      errors.push(`Attach up to ${MAX_CHAT_FILES_PER_MESSAGE} files per message.`);
      break;
    }
    const result = await readComposerFile(file);
    if ("error" in result) {
      errors.push(result.error);
    } else {
      readable.push(result);
    }
  }
  return { files: readable, errors };
}

async function readComposerFile(file: File): Promise<ComposerFileAttachment | { error: string }> {
  let data: Uint8Array;
  try {
    data = await readFileBytes(file);
  } catch {
    return { error: `Couldn't read ${file.name}. It may have been moved or deleted.` };
  }
  const check = classifyChatFile({ name: file.name, declaredType: file.type, bytes: data });
  if (!check.ok) {
    return { error: check.error };
  }
  return {
    id: crypto.randomUUID(),
    name: file.name,
    mediaType: check.mediaType,
    size: data.byteLength,
    kind: check.kind,
    data
  };
}

function readFileBytes(file: File): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(new Error(`Failed reading file: ${file.name}`));
    reader.readAsArrayBuffer(file);
  });
}

export function toChatFileUploads(files: readonly ComposerFileAttachment[]): ChatFileUpload[] {
  return files.map(({ name, mediaType, data }) => ({ name, mediaType, data }));
}

export function extractClipboardFiles(items: DataTransferItem[]): File[] {
  const files = items.flatMap((item) => {
    const file = item.getAsFile();
    return file ? [file] : [];
  });

  if (files.length === 0 && items.length > 0) {
    throw new Error("Failed to read pasted file.");
  }

  return files;
}

export function getFileTransferItems(items: ArrayLike<DataTransferItem>): DataTransferItem[] {
  return Array.from(items).filter(isFileTransferItem);
}

export function isFileTransferItem(item: Pick<DataTransferItem, "kind">): boolean {
  return item.kind === "file";
}

export async function fileToAttachment(file: File): Promise<CodexImageInput> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error(`Failed reading file: ${file.name}`));
    reader.readAsDataURL(file);
  });

  return {
    name: file.name,
    mediaType: file.type || "image/png",
    dataUrl
  };
}
