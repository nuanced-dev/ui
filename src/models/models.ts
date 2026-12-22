export type ISODateString = string;

export type CodexServiceTier = "flex" | "fast" | "ultrafast";

export const CODEX_SERVICE_TIER_OPTIONS: ReadonlyArray<readonly [CodexServiceTier, string]> = [
  ["flex", "Standard"],
  ["fast", "Fast"],
  ["ultrafast", "Ultrafast"],
];

export function isCodexServiceTierSupported(
  modelId: string | undefined,
  serviceTier: CodexServiceTier,
  models: readonly CodexModel[],
): boolean {
  if (serviceTier !== "ultrafast") return true;
  const id = modelId?.trim().toLowerCase();
  if (!id) return false;
  const listed = models.find((model) => model.id.toLowerCase() === id || model.model.toLowerCase() === id);
  return listed?.supportsUltrafast === true;
}

export type CodexApprovalMode = "ask" | "auto" | "full-auto";

export interface AgentBackgroundTask {
  id: string;
  sessionId: string;
  type: string;
  description: string;
  startedAt: ISODateString;
}

export type AssistantMessagePhase = "commentary" | "final_answer";

export interface CollaborationAgentActivityState {
  status: string;
  message?: string;
}

export interface CollaborationAgentActivity {
  tool: string;
  prompt?: string;
  receiverThreadIds: string[];
  agentsStates: Record<string, CollaborationAgentActivityState>;
}

export type ActivityRunState = "running" | "completed" | "failed" | "canceled";

export interface AppToolActivityDetail {
  label: string;
  value: string;
}

export interface AppToolActivity {
  tool: string;
  thread?: { workspaceId: string; threadId: string };
  details?: AppToolActivityDetail[];
  result?: string;
  failed?: boolean;
}

export interface ActivityChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: ISODateString;
  requestId?: string;
  error?: string;
  kind: "activity";
  isStreaming: false;
  activityLabel: string;
  activityState: ActivityRunState;
  activityPhase?: string;
  activityToolName?: string;
  activityCommandPreview?: string;
  activityCommandDisplay?: string;
  activityCommandCwd?: string;
  activityToolOutput?: string;
  activityFilePaths?: string[];
  activityCollaboration?: CollaborationAgentActivity;
  activityAppTool?: AppToolActivity;
  activityRawType?: string;
  activityItemType?: string;
  activityItemId?: string;
  activityStartedAtMs?: number;
  activityEndedAtMs?: number;
  unprompted?: boolean;
}

export interface CodexModel {
  id: string;
  model: string;
  displayName: string;
  description: string;
  upgrade?: string | null;
  isDefault: boolean;
  reasoningEfforts: string[];
  defaultReasoningEffort?: string;
  inputModalities?: string[];
  /** This model's availability is supplied independently of the default provider. */
  hostManaged?: boolean;
  supportsUltrafast?: boolean;
}

export type ApprovalRequestMethod =
  | "item/commandExecution/requestApproval"
  | "item/fileChange/requestApproval"
  | "item/permissions/requestApproval"
  | "execCommandApproval"
  | "applyPatchApproval";

export interface PermissionNetworkProfile {
  enabled?: boolean | null;
  [key: string]: unknown;
}

export interface PermissionFileSystemProfile {
  read?: string[];
  write?: string[];
  readRoots?: string[];
  writeRoots?: string[];
  [key: string]: unknown;
}

export interface ApprovalAdditionalPermissions {
  network?: PermissionNetworkProfile;
  fileSystem?: PermissionFileSystemProfile;
}

export interface RequestPermissionProfile {
  network?: PermissionNetworkProfile;
  fileSystem?: PermissionFileSystemProfile;
}

export interface GrantedPermissionProfile {
  network?: PermissionNetworkProfile;
  fileSystem?: PermissionFileSystemProfile;
}

export type ExecPolicyAmendment = string[];

export interface NetworkPolicyAmendment {
  host: string;
  action: string;
  [key: string]: unknown;
}

export interface NetworkApprovalContext {
  host: string;
  protocol: string;
  [key: string]: unknown;
}

export type CommandApprovalDecision =
  | "accept"
  | "acceptForSession"
  | { acceptWithExecpolicyAmendment: { execpolicy_amendment: ExecPolicyAmendment } }
  | { applyNetworkPolicyAmendment: { network_policy_amendment: NetworkPolicyAmendment } }
  | "decline"
  | "cancel";

export type FileChangeApprovalDecision = "accept" | "acceptForSession" | "decline" | "cancel";

export type PermissionGrantScope = "turn" | "session";

export type LegacyApprovalDecision = "approved" | "denied";

export type CommandApprovalResponse = { decision: CommandApprovalDecision };
export type FileChangeApprovalResponse = { decision: FileChangeApprovalDecision };
export type PermissionsApprovalResponse = {
  permissions: GrantedPermissionProfile;
  scope: PermissionGrantScope;
};
export type LegacyApprovalResponse = { decision: LegacyApprovalDecision };

export type ApprovalResponse =
  | CommandApprovalResponse
  | FileChangeApprovalResponse
  | PermissionsApprovalResponse
  | LegacyApprovalResponse;

export type ApprovalActionTone = "allow" | "deny" | "cancel";

export interface ApprovalAction {
  id: string;
  label: string;
  tone: ApprovalActionTone;
  response: ApprovalResponse;
}

interface ApprovalRequestBase {
  id: string;
  method: ApprovalRequestMethod;
  summary: string;
  detail?: string;
  threadId?: string;
  turnId?: string;
  itemId?: string;
  actions: ApprovalAction[];
}

export interface CommandExecutionApprovalRequest extends ApprovalRequestBase {
  kind: "command_execution";
  method: "item/commandExecution/requestApproval";
  availableDecisions?: CommandApprovalDecision[];
  approvalId?: string;
  command?: string;
  cwd?: string;
  reason?: string;
  networkApprovalContext?: NetworkApprovalContext;
  additionalPermissions?: ApprovalAdditionalPermissions;
  proposedExecpolicyAmendment?: ExecPolicyAmendment;
  proposedNetworkPolicyAmendments?: NetworkPolicyAmendment[];
}

export interface FileChangeApprovalRequest extends ApprovalRequestBase {
  kind: "file_change";
  method: "item/fileChange/requestApproval";
  availableDecisions?: FileChangeApprovalDecision[];
  grantRoot?: string;
  changedPaths?: string[];
  reason?: string;
}

export interface PermissionsApprovalRequest extends ApprovalRequestBase {
  kind: "permissions";
  method: "item/permissions/requestApproval";
  requestedPermissions: RequestPermissionProfile;
  reason?: string;
}

export interface LegacyExecCommandApprovalRequest extends ApprovalRequestBase {
  kind: "legacy_exec_command";
  method: "execCommandApproval";
  conversationId: string;
  callId: string;
  approvalId?: string;
  command: string[];
  cwd: string;
  reason?: string;
}

export interface LegacyApplyPatchApprovalRequest extends ApprovalRequestBase {
  kind: "legacy_apply_patch";
  method: "applyPatchApproval";
  conversationId: string;
  callId: string;
  grantRoot?: string;
  changedPaths: string[];
  reason?: string;
}

export type ApprovalRequest =
  | CommandExecutionApprovalRequest
  | FileChangeApprovalRequest
  | PermissionsApprovalRequest
  | LegacyExecCommandApprovalRequest
  | LegacyApplyPatchApprovalRequest;

export interface UserInputOption {
  label: string;
  description?: string;
  value?: string;
}

export interface UserInputQuestion {
  id: string;
  header?: string;
  question: string;
  options?: UserInputOption[];
  isOther?: boolean;
  isSecret?: boolean;
  preserveOptionValues?: boolean;
  isOptional?: boolean;
  allowEmptyAnswer?: boolean;
}

export interface UserInputRequest {
  id: string;
  threadId?: string;
  turnId?: string;
  itemId?: string;
  questions: UserInputQuestion[];
}

export type UserInputAnswerMap = Record<string, { answers: string[] }>;

export type CodexAuthState = "checking" | "authenticated" | "unauthenticated";

export interface CodexServerStatus {
  authState: CodexAuthState;
  isConnected: boolean;
  updatedAt: ISODateString;
}
