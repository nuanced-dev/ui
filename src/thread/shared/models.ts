import type { AgentBackgroundTask, CodexApprovalMode, CodexModel, CodexServerStatus, CodexServiceTier, ISODateString } from "../../models/models.js";
import type { CodexStatus, ModelFallback, SpecRecord, ThreadRecord, WorkspaceRecord } from "../../models/thread/records.js";
import type { ChatMessage } from "../../models/thread/messages.js";
import type { PendingPrompt } from "../../models/home/hostModels.js";

export * from "../../models/models.js";
export * from "../../models/thread/messages.js";
export * from "../../models/thread/records.js";
export * from "../../models/home/hostModels.js";

export type SpecSidebarIndicatorKind =
  | "queued"
  | "running"
  | "approval_needed"
  | "input_needed"
  | "awaiting_review"
  | "scheduled";

export interface SpecSidebarIndicator {
  workspaceId: string;
  specId: string;
  kind: SpecSidebarIndicatorKind;
  canCancel?: boolean;
  requestId?: string;
  scheduledResumeAt?: string;
}

export const THREAD_TITLE_LOADING_LABEL = "Loading title..." as const;
export const THREAD_TITLE_GENERATION_STATUS_LABEL = "Generating a short title" as const;
export const THREAD_WORKTREE_CREATION_STATUS_LABEL = "Creating a new worktree and branch" as const;

export type ThreadCreationPhase = "generating_title" | "provisioning_worktree";
export type ThreadCreationStatusLabel =
  | "Running worktree setup"
  | typeof THREAD_TITLE_GENERATION_STATUS_LABEL
  | typeof THREAD_WORKTREE_CREATION_STATUS_LABEL;

export interface ThreadCreationProjection {
  workspaceId: string;
  threadId: string;
  parentThreadId?: string;
  phase: ThreadCreationPhase;
  titleLabel: typeof THREAD_TITLE_LOADING_LABEL;
  statusLabel: ThreadCreationStatusLabel;
  createdAt: ISODateString;
}

export interface ThreadTitleLoadingProjection {
  workspaceId: string;
  threadId: string;
  titleLabel: typeof THREAD_TITLE_LOADING_LABEL;
  statusLabel?: typeof THREAD_WORKTREE_CREATION_STATUS_LABEL;
}

export interface CodexModelState {
  models: CodexModel[];
  selectedModel?: string;
  reasoningOptions: string[];
  selectedReasoningEffort?: string;
  selectedServiceTier?: CodexServiceTier;
  selectedApprovalMode?: CodexApprovalMode;
  isRefreshing: boolean;
  fetchError?: string;
  selectionError?: string;
  reasoningError?: string;
  fastModeError?: string;
  approvalModeError?: string;
  modelFallback?: ModelFallback;
  updatedAt: ISODateString;
}

export interface ThreadUiProjection {
  chatMessages: ChatMessage[];
  isStreaming: boolean;
  activeRequestId?: string;
  codexStatus?: CodexStatus;
  codexBanner?: string;
  pendingPrompt?: PendingPrompt;
  backgroundTasks?: AgentBackgroundTask[];
  specMarkdown?: string;
}

export interface AppSnapshot {
  activeWork?: boolean;
  workspaces: WorkspaceRecord[];
  globalHomeThread?: ThreadRecord;
  selectedWorkspaceId?: string;
  selectedThreadId?: string;
  selectedSpecId?: string;
  workspace?: WorkspaceRecord;
  threads: ThreadRecord[];
  selectedThread?: ThreadRecord;
  specs: SpecRecord[];
  selectedSpec?: SpecRecord;
  selectedThreadUi?: ThreadUiProjection;
  selectedSpecUi?: ThreadUiProjection;
  repoBanner?: string;
  appSettings?: { hiddenModelIds: string[] };
  codexServerStatus: CodexServerStatus;
  codexModelState: CodexModelState;
  specSidebarIndicators?: SpecSidebarIndicator[];
  pendingThreadCreations?: ThreadCreationProjection[];
  threadTitleLoaders?: ThreadTitleLoadingProjection[];
}
