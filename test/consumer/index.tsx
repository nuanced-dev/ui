import { createRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { createReview } from "./review";
import {
  BesideToolbar, CommandButton, DocumentFooter, EditorView, FileEditor, GLOBAL_HOME_WORKSPACE_ID,
  HomeDivider, HomeThreads, Icon, SettingsPage, SettingsRow, SettingsSection,
  captureAnchor, connectHost, createDraftStore, createEditorHistory,
  mountFileEditor, redo, setStyleNonce, undo,
  type HomeRequest, type HomeThreadState, type HomeThreadUi, type PriorityList, type ThreadTarget, type VerifyEdit,
  type ComposerFocus, type HomeView, type HomeViewOptions, type TranscriptPosition,
} from "@nuanced/ui";
import "@nuanced/ui/style.css";
import "./consumer.css";

const time = "2000-01-01T00:00:00.000Z";
const home = { workspaceId: GLOBAL_HOME_WORKSPACE_ID, threadId: "home" };
const project = { workspaceId: "project", threadId: "work" };
const drafts = createDraftStore();
const history = createEditorHistory();
const calls: HomeRequest[] = [];
const events = new Set<(event: { scope: string }) => void>();
let priorities: PriorityList = { revision: "r1", items: [{ id: "a", title: "Read draft", done: false, target: project }] };
let running = false;
let failed = false;
let rows = 0;
const tracked = document.documentElement.hasAttribute("data-view");
const focus: [ComposerFocus, string][] = [];
const positions: TranscriptPosition[] = [];
const homeView = createRef<HomeView>();
const options: HomeViewOptions = {
  ref: homeView, preserveComposerFocus: true, preserveTranscriptPosition: true,
  onComposerFocusChange: (state, key) => focus.push([state, key]),
  onTranscriptScroll: position => positions.push(position),
};
let pendingPrompt: HomeThreadUi["pendingPrompt"];
let release: (() => void) | undefined;
const diagrams = document.documentElement.hasAttribute("data-diagrams");
let diagram = diagrams;
const refresh = () => events.forEach(listener => listener({ scope: "home" }));

function snapshot(target: ThreadTarget = home): HomeThreadState {
  const atHome = target.workspaceId === home.workspaceId;
  return {
    home, available: true, capabilities: { remote: false }, hiddenModelIds: [], priorities,
    serverStatus: { authState: "authenticated", isConnected: true, updatedAt: time },
    projects: [{
      id: "other", name: "Other", path: "",
      threads: [{ threadId: project.threadId, workspaceId: "other", title: "Other task", isArchived: false,
        startedByHome: false, automation: false, unread: false, status: "idle", lastModified: time, backgroundTasks: 0 }],
    }, {
      id: project.workspaceId, name: "Project", path: "",
      threads: [{ ...project, title: "Project task", isArchived: false, startedByHome: true,
        automation: false, unread: false, status: "idle", lastModified: time, backgroundTasks: 0 }],
    }],
    thread: {
      target,
      record: { id: target.threadId, title: atHome ? "Home" : "Project task", role: atHome ? "home" : undefined,
        isArchived: false, createdAt: time, lastModified: time },
      ui: {
        isStreaming: running, activeRequestId: running ? "pending" : undefined, pendingPrompt,
        codexBanner: failed ? "Request failed" : undefined,
        chatMessages: [...Array.from({ length: atHome ? rows : 0 }, (_, index) => ({
          id: "row-" + index, kind: "text" as const, role: index % 2 ? "user" as const : "assistant" as const,
          timestamp: time, content: "Row " + index + ". " + "Wrap the text as the available space changes. ".repeat(4),
        })), { id: "response", kind: "text", role: "assistant", timestamp: time,
          content: diagram ? "```mermaid\nflowchart LR\nA --> B\n```" : atHome ? "A **draft** is ready." : "Project response" }],
      },
      modelState: {
        models: [{ id: "base", model: "base", displayName: "Base", description: "", isDefault: true, reasoningEfforts: [] }],
        selectedModel: "base", reasoningOptions: [], isRefreshing: false, updatedAt: time,
      },
    },
  };
}

const host = connectHost({
  async request(input) {
    calls.push(input);
    switch (input.op) {
      case "home-thread":
        if (input.target?.workspaceId === "other") {
          await new Promise<void>(resolve => { release = resolve; });
          return { ok: false, error: "Superseded request" };
        }
        return { ok: true, value: snapshot(input.target) };
      case "home-thread-act":
        if (tracked && input.action.action === "send") {
          failed = false;
          running = true;
        }
        if (input.action.action === "cancel" || input.action.action === "input") {
          running = false;
          pendingPrompt = undefined;
        }
        return { ok: true, value: {} };
      case "home-priorities": {
        if (input.change.revision !== priorities.revision) return { ok: false, error: "Stale revision" };
        const change = input.change.changes[0];
        if (change.action !== "complete") return { ok: false, error: "Unsupported change" };
        priorities = { revision: "r2", items: [{ ...priorities.items[0], done: change.done }] };
        refresh();
        return { ok: true, value: priorities };
      }
      default: return { ok: false, error: "Unsupported operation" };
    }
  },
  onChange(listener) {
    events.add(listener);
    return () => { events.delete(listener); };
  },
});

const styleNonce = document.querySelector<HTMLMetaElement>('meta[name="style-nonce"]')!.content;
setStyleNonce(styleNonce);
const results = { open: "", artifact: "", document: "", edit: "", allowed: false, close: 0, expand: 0, settings: 0 };
const verified: Parameters<VerifyEdit>[] = [];
const finished: string[] = [];
const errors: string[] = [];
const adapter = mountFileEditor(document.getElementById("adapter")!, {
  fileId: "note", content: "First line", styleNonce,
  change(next) { results.edit = next; },
  error(message) { errors.push(message); },
  verifyEdit(...args) { verified.push(args); return results.allowed; },
  finishReview(id) { finished.push(id); },
});

function Consumer({ allowFollowUp = false }: { allowFollowUp?: boolean }) {
  const [text, setText] = useState("Draft");
  const close = () => { results.close++; };
  const expand = () => { results.expand++; };
  return <>
    <div className="workspace home-split">
      <div className="home-slot"><div>
        <HomeThreads host={host} drafts={drafts} appName="Workspace" view={tracked ? options : undefined}
          toolbar={false} actions={<div className="host-actions">Workspace</div>}
          openThread={target => { results.open = target.workspaceId + "/" + target.threadId; host.selectThread(target); }}
          composer={{
            placeholder: "Write a message", runningPlaceholder: "Working", allowFollowUp, allowQuestionDismiss: false,
            diagrams, attachments: false, settings: ["model"], skills: false, destination: "Current document",
            renderArtifact: message => <CommandButton variant="quiet" onClick={() => { results.artifact = message.id; }}>
              View result
            </CommandButton>,
          }} />
      </div></div>
      <HomeDivider close={close} />
      <section className="workspace-content">
        <BesideToolbar title="Draft" expand={expand} close={close} />
        <FileEditor diagrams={diagrams} fileId="draft" content={text} styleNonce={styleNonce} history={history}
          onChange={next => { results.document = next; setText(next); }} />
        <DocumentFooter content={text} saveState="saved" />
      </section>
    </div>
    <SettingsPage title="Preferences">
      <SettingsSection title="Editor">
        <SettingsRow label="Line wrapping">
          <CommandButton variant="icon" aria-label="Toggle wrap" onClick={() => { results.settings++; }}>
            <Icon name="check" />
          </CommandButton>
        </SettingsRow>
      </SettingsSection>
    </SettingsPage>
  </>;
}

function view(selector: string) {
  const node = document.querySelector<HTMLElement>(selector + " .cm-content")!;
  return EditorView.findFromDOM(node)!;
}

const root = createRoot(document.getElementById("root")!);
root.render(<Consumer />);
Object.assign(window, { fixture: {
  review: createReview(root, styleNonce),
  homeView, positions, focus,
  finish: (failure: boolean) => { failed = failure; running = false; refresh(); },
  messages: (count: number) => { rows = count; refresh(); },
  project: () => host.selectThread(project),
  calls, errors, results, verified, finished, adapter, view, undo, redo, captureAnchor, drafts, events,
  back: () => host.selectThread(home),
  slow: () => host.selectThread({ workspaceId: "other", threadId: "work" }),
  waiting: () => Boolean(release),
  resume: () => { host.selectThread(project); release?.(); },
  diagram: () => { diagram = true; refresh(); },
  start: () => { running = true; refresh(); },
  ask: (allowFollowUp = true) => {
    root.render(<Consumer allowFollowUp={allowFollowUp} />);
    running = true;
    pendingPrompt = { kind: "user_input", request: { id: "choice", questions: [
      { id: "label", question: "Draft label", isSecret: true },
      { id: "style", question: "Choose a style", isOther: true, options: [{ label: "Brief" }, { label: "Detailed" }] },
    ] } };
    refresh();
  },
  dispose: () => { root.unmount(); adapter.destroy(); },
} });
