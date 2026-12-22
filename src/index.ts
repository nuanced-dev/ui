export { setNonce as setStyleNonce } from "get-nonce";
export { GLOBAL_HOME_WORKSPACE_ID } from "./models/workspaceIds.js";
export { connectHost } from "./docs/api.js";
export type { HomeBridge, ConnectedHomeHost, HomeHost, HomeQuery, HomeRequest, HostResult, ThreadTarget } from "./docs/api.js";
export { default as HomeThreads, type HomeThreadsProps } from "./docs/HomeThreads.js";
export type { ComposerFocus, HomePosition, HomeView, HomeViewOptions, TranscriptPosition } from "./thread/features/chat/homeView.js";
export { Priorities } from "./docs/Priorities.js";
export { createHomeSelection, type HomeSelection } from "./docs/homeSelection.js";
export { createDraftStore } from "./docs/homeDrafts.js";
export type * from "./shared/homeThread.js";
export type { Priority, PriorityChange, Priorities as PriorityList } from "./shared/priorities.js";
export { ThreadUiRoot } from "./thread/root.js";
export type { ThreadHost, ComposerOptions, UiPreferences } from "./thread/host.js";
export { localThreadApi, type LocalThreadHost } from "./docs/localThreadApi.js";
export { LocalThreadPane, type LocalThreadPaneProps } from "./thread/features/localThread/LocalThreadPane.js";
export { localThreadSnapshot, type LocalThreadSnapshotInput } from "./thread/features/localThread/localThreadSnapshot.js";
export type { AppSnapshot as LocalThreadSnapshot, ChatMessage, CodexModel, ApprovalRequest } from "./thread/shared/models.js";
export type { FilePreviewSource } from "./thread/features/filePreview/LinkProvider.js";
export { ChatComposer, type ChatComposerProps } from "./thread/features/chat/components/ChatComposer.js";
export { ApprovalPanel } from "./thread/features/chat/components/ApprovalPanel.js";
export { ActiveWork } from "./thread/features/chat/ActiveWork.js";
export { BackToHome } from "./thread/features/chat/BackToHome.js";
export type { ComposerDraft, ComposerDraftStore } from "./thread/features/chat/composerDraft.js";
export type { ChatSubmitRequest } from "./thread/features/chat/useChatState.js";
export type { ComposerSettingKey } from "./thread/features/chat/composerSettingsLayout.js";

export { Editor, type EditorPassage, type EditorThreads } from "./docs/Editor.js";
export type { EditCommand } from "./shared/commands.js";
export { captureAnchor } from "./shared/commentAnchors.js";
export { undo, redo } from "@codemirror/commands";
export { EditorView } from "@codemirror/view";
export { FileEditor } from "./docs/FileEditor.js";
export { mountFileEditor } from "./docs/mountFileEditor.js";
export type {
  FileEditor as FileEditorHandle, FileEditorHost, Passage, VerifyEdit,
  EditCandidate, EditDisabledReason, EditorDraftTarget, EditorDraftStore,
} from "./shared/fileEditor.js";
export { createEditorHistory, type EditorHistory } from "./docs/editorHistory.js";
export { DocumentMentionsProvider } from "./docs/documentMentions.js";
export { PeopleProvider, type People } from "./docs/people.js";
export { MentionPeopleProvider } from "./docs/mentionPeople.js";
export type { MentionCandidate } from "./shared/mentions.js";
export { runEditCommand, type ImageSupport, type VideoSupport } from "./docs/markdownEditor.js";
export type * from "./shared/types.js";

export { HomeDivider, BesideToolbar } from "./docs/HomeSplit.js";
export { DocumentFooter } from "./docs/DocumentFooter.js";
export { SaveIndicator, type SaveState } from "./docs/SaveIndicator.js";
export { SettingsPage, SettingsSection, SettingsRow, SettingsLabel } from "./docs/SettingsLayout.js";
export { CommandButton } from "./detent/ui/CommandButton.js";
export { Icon, type IconName } from "./docs/icons.js";
