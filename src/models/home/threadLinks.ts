export interface ThreadLinkTarget {
  workspaceId: string;
  threadId: string;
}

export const THREAD_LINK_PREFIX = "nuanced-thread://";

export const threadLinkHref = (target: ThreadLinkTarget): string =>
  `${THREAD_LINK_PREFIX}${encodeURIComponent(target.workspaceId)}/${encodeURIComponent(target.threadId)}`;
