import type { AppSnapshot as LocalThreadSnapshot } from "../thread/shared/models.js";
import type { PaneTarget as Target } from "../models/remoteHost/paneLinks.js";
import type { CodexImageInput } from "../models/codexImages.js";
import type { ResolvedSkillMention } from "../models/codexSkills.js";
import type { ApprovalResponse, CodexApprovalMode, CodexServiceTier, UserInputAnswerMap } from "../models/models.js";
import type { HomeThreadAction, HomeThreadMessage, HomeThreadRunSettings, HomeThreadUpload } from "../shared/homeThread.js";
import { documentUrlPath } from "../shared/documentLinks.js";
import type { HomeHost } from "./api.js";

export interface LocalThreadHost {
  shown: () => Target | undefined;
  composing: () => { workspaceId: string; execution?: "remote" } | undefined;
  run: (action: HomeThreadAction) => Promise<LocalThreadSnapshot>;
  compose: (workspaceId: string) => Promise<LocalThreadSnapshot>;
}

interface ThreadScope {
  workspaceId?: string;
  specId?: string;
  threadId?: string;
}

interface MessageInput {
  message: string;
  images?: CodexImageInput[];
  files?: HomeThreadUpload[];
  skills?: ResolvedSkillMention[];
}

interface SendInput extends MessageInput, ThreadScope {
  initialExecution?: "remote";
  initialChatModel?: string;
  initialReasoningEffort?: string;
  initialServiceTier?: CodexServiceTier;
  initialApprovalMode?: CodexApprovalMode;
}

const NO_THREAD = "Open a thread first.";
const ADD_PROJECT = "Add a project from the Nuanced sidebar, then start the thread there.";

function messageOf(input: MessageInput): HomeThreadMessage {
  return {
    message: input.message,
    ...(input.images?.length ? { images: input.images.map(({ name, mediaType, dataUrl }) => ({ name, mediaType, dataUrl })) } : {}),
    ...(input.files?.length ? { files: input.files.map(({ name, mediaType, data }) => ({ name, mediaType, data })) } : {}),
    ...(input.skills?.length ? { skills: input.skills } : {}),
  };
}

function initialSettings(input: SendInput): HomeThreadRunSettings | undefined {
  const settings: HomeThreadRunSettings = {
    ...(input.initialChatModel ? { model: input.initialChatModel } : {}),
    ...(input.initialReasoningEffort ? { reasoningEffort: input.initialReasoningEffort } : {}),
    ...(input.initialServiceTier ? { serviceTier: input.initialServiceTier } : {}),
    ...(input.initialApprovalMode ? { approvalMode: input.initialApprovalMode } : {}),
  };
  return Object.keys(settings).length ? settings : undefined;
}

export function localThreadApi(host: LocalThreadHost, services: HomeHost) {
  function scoped(input?: ThreadScope): Target {
    const threadId = input?.threadId ?? input?.specId;
    const target = input?.workspaceId && threadId ? { workspaceId: input.workspaceId, threadId } : host.shown();
    if (!target) throw new Error(NO_THREAD);
    return target;
  }

  return {
    copyText: async (text: string) => {
      if (!services.copyText) throw new Error("Copy is unavailable.");
      await services.copyText(text);
    },
    openPreviewExternal: async ({ url }: { url: string }) => {
      if (documentUrlPath(url, services.documentOrigin) && services.openDocument) await services.openDocument(url);
      else if (services.openExternal) await services.openExternal(url);
      else throw new Error("Opening links is unavailable.");
      return { ok: true };
    },
    sendMessage: async (input: SendInput) => {
      const threadId = input.threadId ?? input.specId;
      if (input.workspaceId && threadId) return host.run({ action: "send", target: { workspaceId: input.workspaceId, threadId }, ...messageOf(input) });
      const composing = host.composing();
      const workspaceId = input.workspaceId ?? composing?.workspaceId;
      if (!workspaceId) throw new Error(ADD_PROJECT);
      const settings = initialSettings(input);
      const execution = input.initialExecution ?? composing?.execution;
      return host.run({ action: "start", workspaceId, ...(settings ? { settings } : {}), ...(execution ? { execution } : {}), ...messageOf(input) });
    },
    steerMessage: async (input: MessageInput & ThreadScope & { requestId: string }) => host.run({ action: "steer", target: scoped(input), requestId: input.requestId, ...messageOf(input) }),
    cancelStream: async () => host.run({ action: "cancel", target: scoped() }),
    respondToUserInput: async (input: ThreadScope & { requestId: string; answers: UserInputAnswerMap }) =>
      host.run({ action: "input", target: scoped(input), requestId: input.requestId, answers: input.answers }),
    respondToApproval: async (input: ThreadScope & { requestId: string; response: ApprovalResponse }) =>
      host.run({ action: "approval", target: scoped(input), requestId: input.requestId, response: input.response }),
    setChatModel: async (input: ThreadScope & { model: string }) => host.run({ action: "settings", target: scoped(input), model: input.model }),
    setChatReasoning: async (input: ThreadScope & { reasoningEffort: string }) => host.run({ action: "settings", target: scoped(input), reasoningEffort: input.reasoningEffort }),
    setServiceTier: async (input: ThreadScope & { serviceTier: CodexServiceTier }) => host.run({ action: "settings", target: scoped(input), serviceTier: input.serviceTier }),
    setApprovalMode: async (input: ThreadScope & { approvalMode: CodexApprovalMode }) => host.run({ action: "settings", target: scoped(input), approvalMode: input.approvalMode }),
    stopBackgroundTasks: async (input: { taskIds?: string[] }) => host.run({ action: "stop-tasks", target: scoped(), ...(input.taskIds?.length ? { taskIds: input.taskIds } : {}) }),
    renameThread: async (input: ThreadScope & { title: string }) => host.run({ action: "rename", target: scoped(input), title: input.title }),
    listCodexSkills: async () => {
      const target = host.shown();
      const workspaceId = host.composing()?.workspaceId;
      return services.listSkills?.(target ? { target } : workspaceId ? { workspaceId } : {}) ?? [];
    },
    selectWorkspace: async (workspaceId: string) => host.compose(workspaceId),
    addWorkspace: services.addWorkspace,
    previews: services.previews,
  };
}
