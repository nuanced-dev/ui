import { createHomeSelection, type HomeSelection } from "./homeSelection.js";
import type { HomeThreadActResult, HomeThreadAction, HomeThreadState } from "../shared/homeThread.js";
import type { PriorityChange, Priorities } from "../shared/priorities.js";
import type { PaneTarget } from "../models/remoteHost/paneLinks.js";
import type { CodexSkillSummary } from "../models/codexSkills.js";
import type { FilePreviewSource } from "../thread/features/filePreview/LinkProvider.js";
import type { AppSnapshot } from "../thread/shared/models.js";

export type ThreadTarget = PaneTarget;
export type HomeQuery = { target?: ThreadTarget; composing?: string };

export interface HomeHost {
  selection?: HomeSelection;
  read(query: HomeQuery): Promise<HomeThreadState>;
  act(action: HomeThreadAction): Promise<HomeThreadActResult>;
  subscribe(listener: () => void): () => void;
  changePriorities?(change: PriorityChange): Promise<Priorities>;
  copyText?(text: string): Promise<void>;
  openExternal?(url: string): Promise<void>;
  documentOrigin?: string;
  openDocument?(url: string): Promise<void>;
  listSkills?(scope: { target?: ThreadTarget; workspaceId?: string }): Promise<CodexSkillSummary[]>;
  addWorkspace?(): Promise<AppSnapshot | undefined>;
  previews?(target: ThreadTarget): FilePreviewSource;
}

interface Requests {
  "home-thread": [HomeQuery, HomeThreadState];
  "home-thread-act": [{ action: HomeThreadAction }, HomeThreadActResult];
  "home-priorities": [{ change: PriorityChange }, Priorities];
  "home-thread-skills": [{ target?: ThreadTarget; workspaceId?: string }, CodexSkillSummary[]];
  "copy-text": [{ text: string }, void];
  "open-external": [{ url: string }, void];
  "document-link-follow": [{ url: string; fromHome: true }, void];
}

export type HomeRequest = {
  [K in keyof Requests]: { op: K } & Requests[K][0]
}[keyof Requests];

export type HostResult<T> = { ok: true; value: T } | { ok: false; error: string };

export interface HomeBridge {
  request(input: HomeRequest): Promise<HostResult<Requests[keyof Requests][1]>>;
  onChange(listener: (event: { scope: string }) => void): () => void;
}

export interface ConnectedHomeHost extends HomeHost {
  selection: HomeSelection;
  selectThread(target: ThreadTarget): void;
}

export function connectHost(bridge: HomeBridge, options: Pick<HomeHost, "documentOrigin" | "previews" | "addWorkspace" | "selection"> = {}): ConnectedHomeHost {
  const selection = options.selection ?? createHomeSelection();
  async function request<K extends keyof Requests>(op: K, input: Requests[K][0]): Promise<Requests[K][1]> {
    const result = await bridge.request({ ...input, op } as HomeRequest);
    if (!result.ok) throw new Error(result.error);
    return result.value as Requests[K][1];
  }
  return {
    ...options,
    selection,
    selectThread: selection.select,
    read: query => request("home-thread", query),
    act: action => request("home-thread-act", { action }),
    subscribe: listener => bridge.onChange(event => {
      if (event.scope === "home" || event.scope === "app") listener();
    }),
    changePriorities: change => request("home-priorities", { change }),
    listSkills: scope => request("home-thread-skills", scope),
    copyText: text => request("copy-text", { text }),
    openExternal: url => request("open-external", { url }),
    openDocument: url => request("document-link-follow", { url, fromHome: true }),
  };
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
