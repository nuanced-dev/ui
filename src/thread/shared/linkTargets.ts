import { GLOBAL_HOME_WORKSPACE_ID, HOME_THREAD_TITLE, type AppSnapshot } from "./models.js";
import { paneError, type PaneResult, type PaneTarget } from "../../models/remoteHost/paneLinks.js";
import { paneTargetKey } from "../../models/filePreview/previewLinks.js";

export { threadLinkHref } from "../../models/home/threadLinks.js";
export { paneError, parsePaneLink, parseWebUrl } from "../../models/remoteHost/paneLinks.js";
export type { FileReference, PaneError, PaneErrorCode, PaneResult, PaneTarget, ParsedLink, PreviewFile } from "../../models/remoteHost/paneLinks.js";
export { MAX_PREVIEW_FILES_PER_TARGET, paneTargetKey } from "../../models/filePreview/previewLinks.js";
export type { FilePreviewContent, ResolvePaneLinkInput, ResolvedPaneLink } from "../../models/filePreview/previewLinks.js";

export function livePaneTargetKeys(snapshot: Pick<AppSnapshot, "workspaces" | "globalHomeThread">): Set<string> {
  const keys = new Set((snapshot.workspaces ?? []).flatMap((workspace) => [
    ...(workspace.threads ?? []).filter((thread) => !thread.isArchived).map((thread) => paneTargetKey({ workspaceId: workspace.id, threadId: thread.id })),
    ...workspace.specs.filter((spec) => !spec.isArchived).map((spec) => paneTargetKey({ workspaceId: workspace.id, threadId: spec.id }))
  ]));
  const home = snapshot.globalHomeThread;
  if (home && !home.isArchived) keys.add(paneTargetKey({ workspaceId: GLOBAL_HOME_WORKSPACE_ID, threadId: home.id }));
  return keys;
}

export function resolveThreadLinkTarget(snapshot: Pick<AppSnapshot, "workspaces"> | undefined, target: PaneTarget): PaneResult<PaneTarget> {
  if (target.workspaceId === GLOBAL_HOME_WORKSPACE_ID) return paneError("target_unavailable", "Thread links open project threads, not Home.");
  const workspace = snapshot?.workspaces.find((candidate) => candidate.id === target.workspaceId);
  if (!workspace || workspace.isArchived) return paneError("target_unavailable", "This thread's project is no longer available.");
  const thread = workspace.threads.find((candidate) => candidate.id === target.threadId);
  if (!thread) return paneError("target_unavailable", "This thread no longer exists.");
  if (thread.isArchived) {
    return paneError("target_unavailable", `"${thread.title}" is archived. Restore it from Settings → Archive to open it.`);
  }
  return { ok: true, value: { workspaceId: workspace.id, threadId: target.threadId } };
}

export interface ThreadTitles {
  workspaces: { id: string; threads: { id: string; title: string }[] }[];
}

export function threadLinkTitle(snapshot: ThreadTitles | undefined, target: PaneTarget): string | undefined {
  if (target.workspaceId === GLOBAL_HOME_WORKSPACE_ID) return HOME_THREAD_TITLE;
  const thread = snapshot?.workspaces.find((workspace) => workspace.id === target.workspaceId)
    ?.threads.find((candidate) => candidate.id === target.threadId);
  return thread?.title.replace(/\s+/g, " ").trim() || undefined;
}

export const THREAD_LINK_FALLBACK_LABEL = "Linked thread";

export interface ThreadLinkLabel {
  before: string;
  label: string;
  after: string;
}

const words = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function threadLinkLabel(text: string, title: string | undefined, target: PaneTarget): ThreadLinkLabel {
  const normalized = text.replace(/\s+/g, " ").trim();
  const reference = !normalized || /nuanced-thread:/i.test(normalized) || normalized === target.threadId
    || (target.threadId.length >= 8 && normalized.includes(target.threadId));
  if (!title) return { before: "", label: reference ? THREAD_LINK_FALLBACK_LABEL : normalized, after: "" };
  const chip = { before: "", label: title, after: "" };
  const textWords = words(normalized);
  const titleWords = words(title);
  const namesThread = textWords.length === 0 || titleWords.some((_, start) =>
    textWords.every((word, offset) => titleWords[start + offset] === word));
  if (reference || namesThread) return chip;
  const match = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(title)}(?![\\p{L}\\p{N}])`, "iu").exec(normalized);
  if (match) return { before: normalized.slice(0, match.index), label: title, after: normalized.slice(match.index + match[0].length) };
  const shared = textWords.filter((word) => titleWords.includes(word)).length;
  if (shared * 2 > textWords.length) return chip;
  return { before: `${normalized} `, label: title, after: "" };
}
