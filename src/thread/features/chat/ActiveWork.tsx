import { CommandButton } from "../../../detent/ui/CommandButton.js";
import { useLayoutEffect, useRef, useState } from "react";
import { GLOBAL_HOME_WORKSPACE_ID, isHomeThread, type AppSnapshot } from "../../shared/models.js";
import { ChevronDownIcon, ChevronRightIcon } from "../../components/ui/icons.js";

type Target = { workspaceId: string; threadId: string };
type Row = Target & { title: string; project: string; detail: string };

function activeRows(snapshot: AppSnapshot) {
  const states = new Map<string, string>();
  for (const { workspaceId, specId, kind } of snapshot.specSidebarIndicators ?? []) {
    const key = JSON.stringify([workspaceId, specId]);
    if (kind === "approval_needed" || kind === "input_needed" || (kind === "running" && !states.has(key))) {
      states.set(key, kind);
    }
  }
  const waiting: Row[] = [];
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
      const rows = state === "running" ? running : waiting;
      rows.push({
        workspaceId: project.id, threadId: thread.id, project: project.name,
        title: thread.title.trim() || "Untitled thread",
        detail: state === "approval_needed" ? "Approval" : state === "input_needed" ? "Question" : ""
      });
    }
  }
  return { waiting, running };
}

export function ActiveWork({ snapshot, open }: {
  snapshot: AppSnapshot;
  open: (target: Target) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const visit = useRef<Target | undefined>(undefined);
  const list = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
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
  const { waiting, running } = activeRows(snapshot);
  const count = waiting.length + running.length;
  function group(label: string, rows: Row[], needs: boolean) {
    if (!rows.length) return null;
    return (
      <section aria-label={label}>
        <h3>
          <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
            <path d={needs ? "M2 2h12v9H9l-4 3v-3H2z M8 4v3 M8 8v1" : "M1 8h3l2-5 4 10 2-5h3"} />
          </svg>
          {label} · {rows.length}
        </h3>
        {rows.map(row => (
          <CommandButton variant="embedded" key={JSON.stringify([row.workspaceId, row.threadId])}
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
          {group("Needs you", waiting, true)}
          {group("Running", running, false)}
          {!count && <p role="status">No active threads</p>}
        </div>
      )}
    </div>
  );
}
