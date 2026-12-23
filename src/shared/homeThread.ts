import type { PaneTarget as Target } from "../models/remoteHost/paneLinks.js";
import type { CodexImageInput } from "../models/codexImages.js";
import type { ResolvedSkillMention } from "../models/codexSkills.js";
import type { HomeChildStatus } from "../models/home/domainTypes.js";
import type { PendingPrompt } from "../models/home/hostModels.js";
import type {
  AgentBackgroundTask,
  ApprovalResponse,
  CodexApprovalMode,
  CodexModel,
  CodexServerStatus,
  CodexServiceTier,
  UserInputAnswerMap,
} from "../models/models.js";
import type { ChatMessage } from "../models/thread/messages.js";
import type { CodexStatus, ModelFallback, ThreadRecord } from "../models/thread/records.js";

export interface HomeThreadUpload {
  name: string;
  mediaType: string;
  data: Uint8Array;
}

export interface HomeThreadListItem {
  workspaceId: string;
  threadId: string;
  title: string;
  isArchived: boolean;
  startedByHome: boolean;
  automation: boolean;
  execution?: "remote";
  status: HomeChildStatus;
  canCancel?: boolean;
  unread: boolean;
  lastModified: string;
  branchName?: string;
  backgroundTasks: number;
}

export interface HomeThreadProject {
  id: string;
  name: string;
  path: string;
  threads: HomeThreadListItem[];
}

export interface HomeThreadModelState {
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
  modelFallback?: ModelFallback;
  updatedAt: string;
}

export interface HomeThreadUi {
  chatMessages: ChatMessage[];
  isStreaming: boolean;
  activeRequestId?: string;
  codexStatus?: CodexStatus;
  codexBanner?: string;
  pendingPrompt?: PendingPrompt;
  backgroundTasks?: AgentBackgroundTask[];
}

export interface HomeThreadView {
  target: Target;
  record: ThreadRecord;
  ui: HomeThreadUi;
  modelState: HomeThreadModelState;
  cwd?: string;
  blockReason?: string;
}

export interface HomeThreadCapabilities {
  remote: boolean;
}

export interface HomeThreadState {
  priorities?: import("./priorities.js").Priorities;
  activeWork?: boolean;
  available: boolean;
  closed?: string;
  home?: Target;
  projects: HomeThreadProject[];
  thread?: HomeThreadView;
  unavailable?: string;
  composing?: { workspaceId: string; modelState: HomeThreadModelState; cwd: string };
  serverStatus: CodexServerStatus;
  hiddenModelIds: string[];
  capabilities: HomeThreadCapabilities;
}

export interface HomeThreadRunSettings {
  model?: string;
  reasoningEffort?: string;
  serviceTier?: CodexServiceTier;
  approvalMode?: CodexApprovalMode;
}

export interface HomeThreadMessage {
  message: string;
  images?: CodexImageInput[];
  files?: HomeThreadUpload[];
  skills?: ResolvedSkillMention[];
}

export type HomeThreadAction =
  | ({ action: "send"; target: Target } & HomeThreadMessage)
  | ({ action: "start"; workspaceId: string; settings?: HomeThreadRunSettings; execution?: "remote" } & HomeThreadMessage)
  | ({ action: "steer"; target: Target; requestId: string } & HomeThreadMessage)
  | { action: "cancel"; target: Target }
  | { action: "approval"; target: Target; requestId: string; response: ApprovalResponse }
  | { action: "input"; target: Target; requestId: string; answers: UserInputAnswerMap }
  | ({ action: "settings"; target: Target } & HomeThreadRunSettings)
  | { action: "stop-tasks"; target: Target; taskIds?: string[] }
  | { action: "rename"; target: Target; title: string }
  | { action: "archive"; target: Target; discardUncommittedChanges?: boolean }
  | { action: "restore"; target: Target }
  | { action: "seen"; target: Target };

export interface HomeThreadActResult {
  target?: Target;
}
