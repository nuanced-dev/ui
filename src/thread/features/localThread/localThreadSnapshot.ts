import {
  GLOBAL_HOME_WORKSPACE_ID,
  isHomeThread,
  type AppSnapshot,
  type CodexModelState,
  type CodexServerStatus,
  type ThreadRecord,
  type ThreadUiProjection,
  type WorkspaceRecord
} from "../../shared/models.js";
import type { PaneTarget } from "../../shared/linkTargets.js";

export interface LocalThreadListItem {
  status?: string;
  canCancel?: boolean;
  threadId: string;
  title: string;
  isArchived: boolean;
  lastModified: string;
  execution?: "remote";
}

export interface LocalThreadProject {
  id: string;
  name: string;
  path: string;
  threads: LocalThreadListItem[];
}

export type LocalThreadModelState = Omit<CodexModelState, "fastModeError" | "approvalModeError">;

export interface LocalThreadView {
  target: PaneTarget;
  record: ThreadRecord;
  ui: ThreadUiProjection;
  modelState: LocalThreadModelState;
  cwd?: string;
  blockReason?: string;
}

export interface LocalThreadSnapshotInput {
  activeWork?: boolean;
  home?: PaneTarget;
  projects: LocalThreadProject[];
  thread?: LocalThreadView;
  composing?: { workspaceId: string; modelState: LocalThreadModelState; cwd: string };
  serverStatus: CodexServerStatus;
  hiddenModelIds: string[];
}

const UNKNOWN_TIME = new Date(0).toISOString();

function listedThread(item: LocalThreadListItem): ThreadRecord {
  return {
    id: item.threadId,
    title: item.title,
    createdAt: item.lastModified,
    lastModified: item.lastModified,
    isArchived: item.isArchived,
    ...(item.execution ? { execution: item.execution } : {})
  };
}

function workspaceRecord(project: LocalThreadProject, shown: LocalThreadView | undefined): WorkspaceRecord {
  const open = shown?.target.workspaceId === project.id ? shown : undefined;
  const threads = project.threads.map((item) => open && item.threadId === open.record.id ? open.record : listedThread(item));
  if (open && !threads.includes(open.record)) {
    threads.push(open.record);
  }
  const lastModified = threads.reduce((latest, thread) => thread.lastModified > latest ? thread.lastModified : latest, UNKNOWN_TIME);
  return {
    id: project.id,
    name: project.name,
    createdAt: UNKNOWN_TIME,
    lastModified,
    lastOpenedAt: lastModified,
    threads,
    specs: [],
    repo: { id: project.id, name: project.name, path: project.path, isGit: true, addedAt: UNKNOWN_TIME },
    isArchived: false
  };
}

function homeRecord(input: LocalThreadSnapshotInput): ThreadRecord | undefined {
  if (input.thread && isHomeThread(input.thread.record)) {
    return input.thread.record;
  }
  if (!input.home) {
    return undefined;
  }
  return {
    id: input.home.threadId,
    title: "Home",
    role: "home",
    createdAt: UNKNOWN_TIME,
    lastModified: UNKNOWN_TIME,
    isArchived: false
  };
}

export function localThreadSnapshot(input: LocalThreadSnapshotInput): AppSnapshot {
  const shown = input.thread;
  const selectedWorkspaceId = shown?.target.workspaceId ?? input.composing?.workspaceId;
  const projects = input.projects
    .filter((project) => project.id !== GLOBAL_HOME_WORKSPACE_ID)
    .map((project) => workspaceRecord(project, shown));
  const outsideProjects = selectedWorkspaceId
    ? workspaceRecord({
        id: selectedWorkspaceId,
        name: selectedWorkspaceId === GLOBAL_HOME_WORKSPACE_ID ? "Home" : "Project",
        path: shown?.cwd ?? input.composing?.cwd ?? selectedWorkspaceId,
        threads: []
      }, shown)
    : undefined;
  const workspace = projects.find((candidate) => candidate.id === selectedWorkspaceId) ?? outsideProjects;
  const modelState = shown?.modelState ?? input.composing?.modelState;
  return {
    activeWork: input.activeWork,
    specSidebarIndicators: input.activeWork ? input.projects.flatMap(project => project.threads.flatMap(item => {
      const kind = item.status;
      if (kind !== "queued" && kind !== "running" && kind !== "approval_needed" && kind !== "input_needed") return [];
      return [{ workspaceId: project.id, specId: item.threadId, kind, canCancel: item.canCancel }];
    })) : undefined,
    workspaces: projects.length > 0 || !workspace ? projects : [workspace],
    globalHomeThread: homeRecord(input),
    selectedWorkspaceId,
    selectedThreadId: shown?.record.id,
    workspace,
    threads: workspace?.threads ?? [],
    selectedThread: shown?.record,
    specs: [],
    selectedThreadUi: shown?.ui,
    repoBanner: shown?.blockReason,
    appSettings: { hiddenModelIds: input.hiddenModelIds },
    codexServerStatus: input.serverStatus,
    codexModelState: modelState
      ? { ...modelState }
      : { models: [], reasoningOptions: [], isRefreshing: false, updatedAt: input.serverStatus.updatedAt },
  };
}
