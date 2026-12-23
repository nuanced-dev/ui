import { createContext, useContext, type ReactNode } from "react";
import type { TextChatMessage } from "../models/thread/messages.js";
import type { ChatVisualization } from "../models/thread/visualizations.js";
import type { localThreadApi } from "../docs/localThreadApi.js";
import type { ComposerSettingKey } from "./features/chat/composerSettingsLayout.js";

export type ThreadHost = ReturnType<typeof localThreadApi>;

export type UiPreferences = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface ComposerOptions {
  /** Stable per-host prefix for controls and external labels targeting `<prefix>-composer-input`. */
  idPrefix?: string;
  preferences?: UiPreferences;
  settings?: readonly ComposerSettingKey[];
  attachments?: boolean;
  diagrams?: boolean;
  skills?: boolean;
  allowFollowUp?: boolean;
  allowQuestionDismiss?: boolean;
  destination?: ReactNode;
  placeholder?: string;
  runningPlaceholder?: string;
  renderArtifact?(message: TextChatMessage): ReactNode;
  renderVisualization?(visualization: ChatVisualization, embedded: boolean): ReactNode;
}

export const ThreadPortal = createContext<HTMLElement | undefined>(undefined);
const ThreadContext = createContext<ThreadHost | undefined>(undefined);
const OptionsContext = createContext<ComposerOptions>({});

export function ThreadProvider({ host, options, children }: {
  host?: ThreadHost;
  options?: ComposerOptions;
  children: ReactNode;
}) {
  return <ThreadContext.Provider value={host}>
    <OptionsContext.Provider value={options ?? {}}>{children}</OptionsContext.Provider>
  </ThreadContext.Provider>;
}

export function useOptionalThreadHost(): ThreadHost | undefined {
  return useContext(ThreadContext);
}

export function useThreadHost(): ThreadHost {
  const host = useContext(ThreadContext);
  if (!host) throw new Error("Pass a thread host to ThreadUiRoot.");
  return host;
}

export function useComposerOptions() {
  return useContext(OptionsContext);
}
