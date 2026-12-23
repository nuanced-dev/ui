import { CommandButton } from "../detent/ui/CommandButton.js";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PaneTarget as Target } from "../models/remoteHost/paneLinks.js";
import { GLOBAL_HOME_WORKSPACE_ID as GLOBAL_HOME_ID } from "../models/workspaceIds.js";
import type { HomeThreadAction, HomeThreadListItem, HomeThreadProject, HomeThreadState } from "../shared/homeThread.js";
import { errorMessage } from "./api.js";
import { Icon } from "./icons.js";

const STATUS_LABELS: Record<HomeThreadListItem["status"], string | undefined> = {
  queued: "Queued",
  running: "Running",
  approval_needed: "Needs approval",
  input_needed: "Needs your answer",
  awaiting_review: "Ready for review",
  failed: "Failed",
  idle: undefined,
};

const newestFirst = (left: HomeThreadListItem, right: HomeThreadListItem) => right.lastModified.localeCompare(left.lastModified);
const targetOf = (thread: HomeThreadListItem): Target => ({ workspaceId: thread.workspaceId, threadId: thread.threadId });

function ThreadRow({ thread, current, onOpen }: { thread: HomeThreadListItem; current: boolean; onOpen: (thread: HomeThreadListItem) => void }) {
  const status = STATUS_LABELS[thread.status];
  const shownState = thread.status !== "idle" || thread.unread;
  return (
    <CommandButton variant="embedded"
      className={thread.unread ? "home-threads-row unread" : "home-threads-row"}
      aria-current={current ? "true" : undefined}
      title={[thread.title, status, thread.branchName].filter(Boolean).join(" · ")}
      onClick={() => onOpen(thread)}
    >
      <span
        className="home-threads-state"
        data-status={thread.status}
        data-unread={thread.status === "idle" && thread.unread ? "" : undefined}
        role={shownState ? "img" : undefined}
        aria-label={shownState ? status ?? "Unread" : undefined}
      />
      <span className="home-threads-title">{thread.title || "New thread"}</span>
      {thread.backgroundTasks > 0 && <span className="home-threads-mark" title="Background tasks still running">{thread.backgroundTasks} in background</span>}
      {thread.automation && <span className="home-threads-mark" title="Started by an automation">Automation</span>}
      {thread.execution === "remote" && <span className="home-threads-mark" title="Runs remotely">Remote</span>}
    </CommandButton>
  );
}

export function HomeThreadList({ state, selected, onSelect, onCompose, onAct }: {
  state: HomeThreadState;
  selected?: Target;
  onSelect: (target: Target) => void;
  onCompose: (workspaceId: string, execution?: "remote") => void;
  onAct: (action: HomeThreadAction) => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<{ top: number; right: number }>();
  const [failure, setFailure] = useState<string>();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  const projects = state.projects.filter((project) => project.id !== GLOBAL_HOME_ID);
  const live = (project: HomeThreadProject) => project.threads.filter((thread) => !thread.isArchived).sort(newestFirst);
  const archived = projects.flatMap((project) => project.threads.filter((thread) => thread.isArchived).map((thread) => ({ thread, project: project.name }))).sort((left, right) => newestFirst(left.thread, right.thread));
  const waiting = projects.flatMap(live).filter((thread) => thread.unread || thread.status === "approval_needed" || thread.status === "input_needed").length;
  const home = state.home;
  const isCurrent = (thread: HomeThreadListItem) => selected?.workspaceId === thread.workspaceId && selected.threadId === thread.threadId;

  useLayoutEffect(() => {
    if (!open || !trigger.current) return;
    const rect = trigger.current.getBoundingClientRect();
    setPlace({ top: rect.bottom + 6, right: Math.max(8, window.innerWidth - rect.right) });
    panel.current?.querySelector<HTMLElement>('[aria-current="true"], button')?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!panel.current?.contains(target) && !trigger.current?.contains(target)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [open]);

  const close = (refocus: boolean) => {
    setOpen(false);
    setFailure(undefined);
    if (refocus) trigger.current?.focus();
  };
  const openThread = (thread: HomeThreadListItem) => {
    close(false);
    onSelect(targetOf(thread));
    if (thread.unread) void onAct({ action: "seen", target: targetOf(thread) }).catch(() => undefined);
  };
  const compose = (workspaceId: string, execution?: "remote") => {
    close(false);
    onCompose(workspaceId, execution);
  };
  const restore = (thread: HomeThreadListItem) => {
    setFailure(undefined);
    void onAct({ action: "restore", target: targetOf(thread) }).catch((caught) => setFailure(errorMessage(caught)));
  };

  return (
    <>
      <CommandButton variant="embedded" ref={trigger} className={open ? "quiet active home-threads-trigger" : "quiet home-threads-trigger"} aria-haspopup="dialog" aria-expanded={open} onClick={() => (open ? close(false) : setOpen(true))}>
        <Icon name="agents" />
        Threads
        {waiting > 0 && <span className="count" aria-label={`${waiting} waiting for you`}>{waiting}</span>}
      </CommandButton>
      {open && (
        <div
          ref={panel}
          className="home-threads"
          role="dialog"
          aria-label="Threads on this Mac"
          style={place ?? { visibility: "hidden" }}
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            event.stopPropagation();
            close(true);
          }}
        >
          {home && (
            <CommandButton variant="embedded" className="home-threads-row" aria-current={selected?.workspaceId === home.workspaceId && selected.threadId === home.threadId ? "true" : undefined} onClick={() => { close(false); onSelect(home); }}>
              <span className="home-threads-state" />
              <span className="home-threads-title">Home</span>
            </CommandButton>
          )}
          {failure && <p className="home-threads-error" role="alert">{failure}</p>}
          {projects.length === 0 && <p className="home-threads-empty">Add a project in the sidebar to start threads in it.</p>}
          {projects.map((project) => {
            const threads = live(project);
            return (
              <section key={project.id} aria-label={project.name}>
                <div className="home-threads-group">
                  <span title={project.path}>{project.name}</span>
                  {state.capabilities.remote && <CommandButton variant="embedded" aria-label={`New remote thread in ${project.name}`} onClick={() => compose(project.id, "remote")}>New remote thread</CommandButton>}
                  <CommandButton variant="embedded" aria-label={`New thread in ${project.name}`} onClick={() => compose(project.id)}><Icon name="plus" />New thread</CommandButton>
                </div>
                {threads.length === 0 && <p className="home-threads-empty">No threads yet.</p>}
                {threads.map((thread) => <ThreadRow key={thread.threadId} thread={thread} current={isCurrent(thread)} onOpen={openThread} />)}
              </section>
            );
          })}
          {archived.length > 0 && (
            <details className="home-threads-archived">
              <summary className="home-threads-group"><span>Archived ({archived.length})</span></summary>
              {archived.map(({ thread, project }) => (
                <div key={`${thread.workspaceId}:${thread.threadId}`} className="home-threads-row">
                  <span className="home-threads-title" title={`${thread.title} · ${project}`}>{thread.title || "New thread"}</span>
                  <CommandButton variant="embedded" className="home-threads-restore" aria-label={`Restore ${thread.title || "thread"}`} onClick={() => restore(thread)}>Restore</CommandButton>
                </div>
              ))}
            </details>
          )}
        </div>
      )}
    </>
  );
}
