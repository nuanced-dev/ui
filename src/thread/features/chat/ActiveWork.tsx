import { CommandButton } from "../../../detent/ui/CommandButton.js";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { GLOBAL_HOME_WORKSPACE_ID, isHomeThread, type AppSnapshot, type SpecSidebarIndicator } from "../../shared/models.js";
import { ChevronDownIcon, ChevronRightIcon } from "../../components/ui/icons.js";

type Target = { workspaceId: string; threadId: string };
type Row = Target & { title: string; project: string; detail: string; canCancel?: boolean };

function activeRows(snapshot: AppSnapshot) {
  const states = new Map<string, SpecSidebarIndicator>();
  for (const indicator of snapshot.specSidebarIndicators ?? []) {
    const { workspaceId, specId, kind } = indicator;
    const key = JSON.stringify([workspaceId, specId]);
    if (kind === "approval_needed" || kind === "input_needed" ||
        (kind === "running" && states.get(key)?.kind === "queued") ||
        ((kind === "running" || kind === "queued") && !states.has(key))) {
      states.set(key, indicator);
    }
  }
  const waiting: Row[] = [];
  const queued: Row[] = [];
  const running: Row[] = [];
  for (const project of snapshot.workspaces) {
    if (!states.size) break;
    if (project.isArchived || project.id === GLOBAL_HOME_WORKSPACE_ID) continue;
    for (const thread of project.threads) {
      if (thread.isArchived || isHomeThread(thread)) continue;
      const key = JSON.stringify([project.id, thread.id]);
      const state = states.get(key);
      if (!state) continue;
      states.delete(key);
      const rows = state.kind === "running" ? running : state.kind === "queued" ? queued : waiting;
      rows.push({
        workspaceId: project.id, threadId: thread.id, project: project.name,
        title: thread.title.trim() || "Untitled thread",
        canCancel: state.canCancel,
        detail: state.kind === "approval_needed" ? "Approval" : state.kind === "input_needed" ? "Question" : ""
      });
    }
  }
  return { waiting, running, queued };
}

export function ActiveWork({ snapshot, open, onCancelWork }: {
  snapshot: AppSnapshot;
  onCancelWork?: (target: Target) => void;
  open: (target: Target) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const visit = useRef<Target | undefined>(undefined);
  const list = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const restoreFocus = useCallback((button: HTMLButtonElement | null) => {
    if (!button) return;
    return () => {
      if (button === button.ownerDocument.activeElement) toggle.current?.focus({ preventScroll: true });
    };
  }, []);
  const offset = useRef(0);
  const home = snapshot.selectedWorkspaceId === GLOBAL_HOME_WORKSPACE_ID && isHomeThread(snapshot.selectedThread);
  useLayoutEffect(() => {
    if (!home) {
      const target = visit.current;
      if (target && (target.workspaceId !== snapshot.selectedWorkspaceId || target.threadId !== snapshot.selectedThreadId)) {
        visit.current = undefined;
      }
      return;
    }
    if (!expanded || !list.current) return;
    list.current.scrollTop = offset.current;
    const visited = visit.current;
    if (visited) {
      const row = Array.from(list.current.querySelectorAll("button")).find(button =>
        button.dataset.workspace === visited.workspaceId && button.dataset.thread === visited.threadId);
      (row ?? toggle.current)?.focus({ preventScroll: true });
      visit.current = undefined;
    }
  }, [home, expanded, snapshot.selectedWorkspaceId, snapshot.selectedThreadId]);

  if (!home) return null;
  const { waiting, running, queued } = activeRows(snapshot);
  const count = waiting.length + running.length + queued.length;
  function group(label: string, rows: Row[], action?: "Stop" | "Cancel") {
    if (!rows.length) return null;
    return (
      <section aria-label={label}>
        <h3>
          <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
            <path d={!action ? "M2 2h12v9H9l-4 3v-3H2z M8 4v3 M8 8v1" : "M1 8h3l2-5 4 10 2-5h3"} />
          </svg>
          {label} · {rows.length}
        </h3>
        {rows.map(row => (
          <div className="active-work-row" key={JSON.stringify([row.workspaceId, row.threadId])}>
            <CommandButton variant="embedded" ref={restoreFocus}
              data-workspace={row.workspaceId} data-thread={row.threadId}
              onClick={() => {
                offset.current = list.current?.scrollTop ?? 0;
                visit.current = row;
                open({ workspaceId: row.workspaceId, threadId: row.threadId });
              }}>
              <span>{row.title}</span>
              <small>{row.project}{row.detail && " · " + row.detail}</small>
              <ChevronRightIcon className="size-3.5" />
            </CommandButton>
            {action && row.canCancel === true && onCancelWork && (
              <CommandButton variant="embedded" className="active-work-cancel" ref={restoreFocus}
                aria-label={action + " " + row.title + " · " + row.project}
                onClick={() => onCancelWork({ workspaceId: row.workspaceId, threadId: row.threadId })}>
                {action}
              </CommandButton>
            )}
          </div>
        ))}
      </section>
    );
  }
  return (
    <div className="active-work" onKeyDown={event => {
      if (event.key === "Escape" && expanded) {
        event.stopPropagation();
        setExpanded(false);
        toggle.current?.focus();
      }
    }}>
      <CommandButton variant="embedded" ref={toggle} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <span aria-live="polite">Active work · {count}</span>
        {waiting.length > 0 && <small>{waiting.length} need{waiting.length === 1 ? "s" : ""} you</small>}
        <ChevronDownIcon className="size-3.5" />
      </CommandButton>
      {expanded && (
        <div className="active-work-list" ref={list} onScroll={event => { offset.current = event.currentTarget.scrollTop; }}>
          {group("Needs you", waiting)}
          {group("Running", running, "Stop")}
          {group("Queued", queued, "Cancel")}
          {!count && <p role="status">No active threads</p>}
        </div>
      )}
    </div>
  );
}
