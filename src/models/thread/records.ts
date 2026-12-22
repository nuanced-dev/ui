import type { ISODateString } from "../models.js";

export interface RepoRecord {
  id: string;
  name: string;
  path: string;
  isGit: boolean;
  addedAt: ISODateString;
}

export interface SpecRecord {
  id: string;
  name: string;
  lifecycleState?: "active" | "archived" | "unavailable";
  worktreePath?: string;
  sourceRepoPath?: string;
  isArchived: boolean;
}

export type ThreadRole = "home";

export const HOME_THREAD_TITLE = "Home";
export { GLOBAL_HOME_WORKSPACE_ID } from "../workspaceIds.js";

export function isHomeThread(thread: Pick<ThreadRecord, "role"> | undefined): boolean {
  return thread?.role === "home";
}

export interface ThreadRecord {
  id: string;
  title: string;
  role?: ThreadRole;
  parentThreadId?: string;
  execution?: "remote" | "retired";
  createdAt: ISODateString;
  lastModified: ISODateString;
  isArchived: boolean;
  worktree?: { path: string };
  spec?: { fileName: string };
}

export function hasAnyWorktreeIdentity(spec: Pick<SpecRecord, "worktreePath" | "sourceRepoPath">): boolean {
  return Boolean(
    spec.worktreePath?.trim() ||
      spec.sourceRepoPath?.trim()
  );
}

export function hasCompleteWorktreeIdentity(spec: Pick<SpecRecord, "worktreePath" | "sourceRepoPath">): boolean {
  return Boolean(
    spec.worktreePath?.trim() &&
      spec.sourceRepoPath?.trim()
  );
}

export function isSpecEffectivelyArchived(spec: Pick<SpecRecord, "isArchived" | "lifecycleState">): boolean {
  return spec.isArchived || spec.lifecycleState === "archived";
}

export interface WorkspaceRecord {
  id: string;
  name: string;
  createdAt: ISODateString;
  lastModified: ISODateString;
  lastOpenedAt: ISODateString;
  sortOrder?: number;
  isExpanded?: boolean;

  threads: ThreadRecord[];
  specs: SpecRecord[];
  repo: RepoRecord;
  isArchived: boolean;
}

export interface CodexStatus {
  phase: string;
  message?: string;
  rawType?: string;
  itemType?: string;
  itemId?: string;
  timestampMs?: number;
}

export interface ModelFallback {
  savedModel: string;
  model: string;
  reason: string;
}
