export const CHAT_IMAGE_MEDIA_TYPES: readonly string[] = ["image/png", "image/jpeg", "image/gif", "image/webp"];
export const MAX_CHAT_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_CHAT_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_CHAT_FILES_PER_MESSAGE = 10;

export type ChatFileKind = "text" | "pdf";

export interface ChatFileUpload {
  name: string;
  mediaType: string;
  data: Uint8Array;
}

export interface ChatFileAttachment {
  name: string;
  mediaType: string;
  size: number;
  path: string;
}

export type ChatFileCheck =
  | { ok: true; kind: ChatFileKind; mediaType: string }
  | { ok: false; error: string };

export function isSupportedChatImageType(mediaType: string): boolean {
  return CHAT_IMAGE_MEDIA_TYPES.includes(mediaType.toLowerCase());
}

export function chatImageSizeError(name: string, bytes: number): string | undefined {
  return bytes > MAX_CHAT_IMAGE_BYTES ? `${name} is larger than the ${formatByteSize(MAX_CHAT_IMAGE_BYTES)} image limit.` : undefined;
}

export function classifyChatFile(args: { name: string; declaredType: string; bytes: Uint8Array }): ChatFileCheck {
  if (args.bytes.byteLength > MAX_CHAT_FILE_BYTES) {
    return { ok: false, error: `${args.name} is larger than the ${formatByteSize(MAX_CHAT_FILE_BYTES)} file limit.` };
  }
  if (isPdf(args.bytes)) {
    return { ok: true, kind: "pdf", mediaType: "application/pdf" };
  }
  if (isUtf8Text(args.bytes)) {
    return { ok: true, kind: "text", mediaType: textMediaType(args.declaredType) };
  }
  return { ok: false, error: `${args.name} can't be attached. Agents can read images, PDFs, and text files.` };
}

export function chatFileModelError(kind: ChatFileKind, name: string, modalities: string[] | undefined): string | undefined {
  if (kind === "pdf" && !modalities?.includes("pdf")) {
    return `This model can't read ${name}. Choose a model that supports PDFs or remove the file.`;
  }
  return undefined;
}

export function formatByteSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${Math.round(bytes / 1024)} KB`;
  }
  const megabytes = bytes / (1024 * 1024);
  return `${Number.isInteger(megabytes) ? megabytes : megabytes.toFixed(1)} MB`;
}

function isPdf(bytes: Uint8Array): boolean {
  return bytes.length >= 5 && String.fromCharCode(...bytes.subarray(0, 5)) === "%PDF-";
}

function isUtf8Text(bytes: Uint8Array): boolean {
  if (bytes.includes(0)) {
    return false;
  }
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

function textMediaType(declaredType: string): string {
  const type = declaredType.trim().toLowerCase();
  if (type.startsWith("text/") || /[/+](json|xml)$/.test(type) || type === "application/javascript") {
    return type;
  }
  return "text/plain";
}
