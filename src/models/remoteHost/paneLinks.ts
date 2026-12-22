import { THREAD_LINK_PREFIX } from "../home/threadLinks.js";

export interface PaneTarget {
  workspaceId: string;
  threadId: string;
}

export interface FileReference {
  line?: number;
  column?: number;
  endLine?: number;
  heading?: string;
  time?: number;
}

export type PaneErrorCode = "invalid_url" | "invalid_reference" | "blocked_scheme" | "unsupported_format" |
  "file_missing" | "file_unreadable" | "file_too_large" | "worktree_unavailable" |
  "target_unavailable" | "open_failed";

export interface PreviewFile extends PaneTarget {
  fileId: string;
  path: string;
  name: string;
  format: "text" | "markdown" | "video" | "image" | "html";
  size: number;
  modifiedAt: number;
  reference?: FileReference;
}

export interface PaneError {
  ok: false;
  code: PaneErrorCode;
  message: string;
  file?: PreviewFile;
}

export type PaneResult<T> = { ok: true; value: T } | PaneError;
export type ParsedLink = { kind: "web"; url: string } | { kind: "anchor"; heading: string } |
  { kind: "file"; path: string; fileUrl: boolean; reference?: FileReference } | { kind: "thread"; target: PaneTarget };

function parseThreadLink(value: string): PaneResult<ParsedLink> {
  const parts = value.slice(THREAD_LINK_PREFIX.length).split("/");
  try {
    const [workspaceId, threadId] = parts.map((part) => decodeURIComponent(part));
    if (parts.length === 2 && workspaceId?.trim() && threadId?.trim()) {
      return { ok: true, value: { kind: "thread", target: { workspaceId, threadId } } };
    }
  } catch {}
  return paneError("invalid_reference", "This thread link is invalid.");
}

export const paneError = (code: PaneErrorCode, message: string, file?: PreviewFile): PaneError =>
  ({ ok: false, code, message, ...(file ? { file } : {}) });

export function parseWebUrl(raw: string): PaneResult<string> {
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return paneError("blocked_scheme", "This link type is not supported.");
    }
    if (url.username || url.password) return paneError("invalid_url", "URLs containing login credentials are not supported.");
    return { ok: true, value: url.toString() };
  } catch {
    return paneError("invalid_url", "This link is not a valid web address.");
  }
}

export function parsePaneLink(raw: string): PaneResult<ParsedLink> {
  if (typeof raw !== "string" || !raw.trim() || Array.from(raw).some((character) => character.charCodeAt(0) < 32)) {
    return paneError("invalid_url", "This link is empty or invalid.");
  }
  const value = raw.trim();
  if (value.toLowerCase().startsWith(THREAD_LINK_PREFIX)) return parseThreadLink(value);
  if (/^https?:/i.test(value)) {
    const web = parseWebUrl(value);
    return web.ok ? { ok: true, value: { kind: "web", url: web.value } } : web;
  }
  const drive = /^[a-z]:[\\/]/i.test(value);
  const fileUrl = /^file:/i.test(value);
  const unsupportedUrl = /^(?:javascript|vbscript|data|blob|about|mailto|tel|sms|ftp|ftps|nuanced):/i.test(value)
    || /^[a-z][a-z\d+.-]*:\/\//i.test(value);
  if (!drive && !fileUrl && unsupportedUrl) {
    return paneError("blocked_scheme", "This link type is not supported.");
  }
  try {
    if (value.startsWith("#")) {
      const heading = decodeURIComponent(value.slice(1));
      return heading ? { ok: true, value: { kind: "anchor", heading } } : paneError("invalid_reference", "The heading reference is empty.");
    }
    let path = value;
    let reference: FileReference | undefined;
    const hash = path.indexOf("#");
    if (hash >= 0) {
      const fragment = decodeURIComponent(path.slice(hash + 1));
      path = path.slice(0, hash);
      const lines = /^L(\d+)(?:-L?(\d+))?$/.exec(fragment);
      if (fragment.startsWith("t=")) {
        const time = parseMediaTime(fragment.slice(2));
        if (time === undefined) return paneError("invalid_reference", "This video timestamp is invalid. Use a time like #t=42 or #t=1:05.");
        reference = { time };
      } else if (lines) {
        reference = { line: Number(lines[1]), ...(lines[2] ? { endLine: Number(lines[2]) } : {}) };
      } else if (/^L\d/.test(fragment) || !fragment) {
        return paneError("invalid_reference", "This file reference is invalid.");
      } else {
        reference = { heading: fragment };
      }
    }
    const location = /:(\d+)(?::(\d+))?$/.exec(path);
    if (location) {
      path = path.slice(0, location.index);
      reference = { line: Number(location[1]), ...(location[2] ? { column: Number(location[2]) } : {}) };
    }
    if (reference && [reference.line, reference.column, reference.endLine].some((n) => n !== undefined && (!Number.isSafeInteger(n) || n < 1))) {
      return paneError("invalid_reference", "Line and column numbers must be positive integers.");
    }
    if (reference?.endLine && reference.line && reference.endLine < reference.line) {
      return paneError("invalid_reference", "The end line precedes the start line.");
    }
    if (!fileUrl) path = decodeURIComponent(path);
    if (!path || path.includes("\0") || /^[a-z]:(?![\\/])/i.test(path) || /:-\d+(?::\d+)?$/.test(path)) {
      return paneError("invalid_reference", "This file path or reference is invalid.");
    }
    return { ok: true, value: { kind: "file", path, fileUrl, reference } };
  } catch {
    return paneError("invalid_url", "This link contains invalid escaping.");
  }
}

function parseMediaTime(value: string): number | undefined {
  const clock = value.replace(/^npt:/, "");
  const parts = clock.includes(":") ? clock.split(":") : [clock.replace(/s$/, "")];
  if (parts.length > 3 || !/^\d+(?:\.\d+)?$/.test(parts.at(-1)!) || parts.slice(0, -1).some((part) => !/^\d+$/.test(part))) return undefined;
  const numbers = parts.map(Number);
  if (numbers.slice(1).some((part) => part >= 60)) return undefined;
  const seconds = numbers.reduce((total, part) => total * 60 + part, 0);
  return Number.isFinite(seconds) && seconds <= Number.MAX_SAFE_INTEGER ? seconds : undefined;
}
