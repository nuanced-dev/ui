import { CommandButton } from "../detent/ui/CommandButton.js";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { BackToHome } from "../thread/features/chat/BackToHome.js";
import { LocalThreadPane } from "../thread/features/localThread/LocalThreadPane.js";
import { ThreadUiRoot } from "../thread/root.js";
import type { ComposerOptions } from "../thread/host.js";
import type { ComposerDraftStore } from "../thread/features/chat/composerDraft.js";
import type { HomeViewOptions } from "../thread/features/chat/homeView.js";
import type { HomeSelection } from "./homeSelection.js";
import type { PaneTarget as Target } from "../models/remoteHost/paneLinks.js";
import { Priorities } from "./Priorities.js";
import { documentUrlPath } from "../shared/documentLinks.js";
import { GLOBAL_HOME_WORKSPACE_ID as GLOBAL_HOME_ID } from "../models/workspaceIds.js";
import type { HomeThreadListItem } from "../shared/homeThread.js";
import { errorMessage, type HomeHost } from "./api.js";
import { RowMenu } from "./RowMenu.js";
import { HomeThreadList } from "./HomeThreadList.js";
import { Icon } from "./icons.js";
import { createDraftStore } from "./homeDrafts.js";
import { useLocalThread } from "./useLocalThread.js";

export function useTheme(): "light" | "dark" {
  const read = () => (document.documentElement.dataset.theme === "light" ? "light" as const : "dark" as const);
  const [theme, setTheme] = useState(read);
  useEffect(() => {
    const observer = new MutationObserver(() => setTheme(read()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);
  return theme;
}

const UNCOMMITTED = /uncommitted/i;
const sameTarget = (left: Target | undefined, right: Target | undefined) =>
  left?.workspaceId === right?.workspaceId && left?.threadId === right?.threadId;

function ThreadTitle({ title, renaming, onRename, onDone }: { title: string; renaming: boolean; onRename: (title: string) => void; onDone: () => void }) {
  if (!renaming) return <span>{title}</span>;
  const finish = (value: string | undefined) => {
    const next = value?.trim();
    onDone();
    if (next && next !== title) onRename(next);
  };
  return (
    <input
      className="home-thread-title-input"
      aria-label="Thread name"
      defaultValue={title}
      maxLength={400}
      autoFocus
      onFocus={(event) => event.currentTarget.select()}
      onBlur={(event) => finish(event.currentTarget.value)}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        finish(event.key === "Enter" ? event.currentTarget.value : undefined);
      }}
    />
  );
}

export interface HomeThreadsProps {
  appName?: string;
  host: HomeHost;
  selection?: HomeSelection;
  toolbar?: boolean;
  actions?: ReactNode;
  onCancelWork?: (target: Target) => void;
  openThread?: (target: Target) => void;
  composer?: ComposerOptions;
  drafts?: ComposerDraftStore;
  view?: HomeViewOptions;
  sidebarToggle?: ReactNode;
  otherComputers?: ReactNode;
  remotePane?: ReactNode;
  remoteTitle?: string;
}

// A different host owns a separate selection, subscription and in-memory drafts.
export default function HomeThreads(props: HomeThreadsProps) {
  const [binding, setBinding] = useState({ host: props.host, generation: 0 });
  if (binding.host !== props.host) {
    setBinding({ host: props.host, generation: binding.generation + 1 });
    return null;
  }
  return <BoundHomeThreads key={binding.generation} {...props} />;
}

function BoundHomeThreads({ host, selection, toolbar = true, actions, openThread, onCancelWork, composer, appName = "Nuanced", drafts, view, sidebarToggle, otherComputers, remotePane, remoteTitle }: HomeThreadsProps) {
  const theme = useTheme();
  const origin = host.documentOrigin;
  const [localDrafts] = useState(() => createDraftStore());
  const isDocument = useCallback((href: string) => Boolean(documentUrlPath(href, origin)), [origin]);
  const { state, snapshot, composing, failure, select, compose, act, api } = useLocalThread(host, selection ?? host.selection);
  const [menu, setMenu] = useState<HTMLElement>();
  const [renaming, setRenaming] = useState(false);
  const [notice, setNotice] = useState<{ message: string; discard?: Target }>();
  const seen = useRef<string | undefined>(undefined);
  const showing = useRef<Target | undefined>(undefined);

  const remote = remotePane !== undefined && remotePane !== null && remotePane !== false;
  const home = state?.home;
  const shown = composing ? undefined : state?.thread;
  const onHome = !composing && (!shown || sameTarget(shown.target, home) || shown.target.workspaceId === GLOBAL_HOME_ID);
  const listed: HomeThreadListItem | undefined = shown
    ? state?.projects.find((project) => project.id === shown.target.workspaceId)?.threads.find((thread) => thread.threadId === shown.target.threadId)
    : undefined;
  const composingIn = composing ? state?.projects.find((project) => project.id === composing.workspaceId)?.name : undefined;
  const title = composing
    ? `New thread${composingIn ? ` in ${composingIn}` : ""}${composing.execution === "remote" ? " (remote)" : ""}`
    : shown?.record.title.trim() || "New thread";
  const closed = state ? state.closed ?? (state.available ? undefined : "Home isn't available here.") : failure;
  const unavailable = !composing && !shown && state?.unavailable ? state.unavailable : undefined;
  const discard = notice?.discard;
  showing.current = shown?.target;

  useEffect(() => {
    setRenaming(false);
    setMenu(undefined);
    setNotice(undefined);
  }, [shown?.target.workspaceId, shown?.target.threadId, composing?.workspaceId]);

  useEffect(() => {
    if (remote || !shown || !listed?.unread) return;
    const mark = `${shown.target.workspaceId}:${shown.target.threadId}:${listed.lastModified}`;
    if (seen.current === mark) return;
    seen.current = mark;
    void act({ action: "seen", target: shown.target }).catch(() => undefined);
  }, [remote, shown, listed?.unread, listed?.lastModified, act]);

  const run = useCallback((action: Parameters<typeof act>[0], after?: () => void) => {
    setNotice(undefined);
    void act(action).then(after).catch((caught) => {
      const message = errorMessage(caught);
      setNotice({ message, ...(action.action === "archive" && !action.discardUncommittedChanges && UNCOMMITTED.test(message) ? { discard: action.target } : {}) });
    });
  }, [act]);
  const backHome = useCallback(() => {
    if (home) select(home);
  }, [home, select]);
  const archive = useCallback((target: Target, discardUncommittedChanges?: boolean) => {
    run({ action: "archive", target, ...(discardUncommittedChanges ? { discardUncommittedChanges } : {}) }, () => {
      if (sameTarget(showing.current, target)) backHome();
    });
  }, [run, backHome]);

  return (
    <>
      {actions}
      {toolbar && <header className="toolbar" data-local-home={onHome && !remote && !closed ? "" : undefined}>
        <div className="breadcrumbs">
          {sidebarToggle}
          {remote ? <span>{remoteTitle ?? "Home"}</span> : onHome ? <span>Home</span> : (
            <>
              <BackToHome className="icon-button home-return" onClick={backHome} />
              <ThreadTitle title={title} renaming={renaming && Boolean(shown)} onDone={() => setRenaming(false)} onRename={(next) => shown && run({ action: "rename", target: shown.target, title: next })} />
            </>
          )}
        </div>
        <div className="toolbar-actions">
          {otherComputers}
          {!remote && state && !closed && <HomeThreadList state={state} selected={shown?.target} onSelect={select} onCompose={compose} onAct={act} />}
          {!remote && shown && !onHome && (
            <CommandButton variant="icon" aria-label="Thread actions" aria-haspopup="menu" aria-expanded={Boolean(menu)} onClick={(event) => setMenu(menu ? undefined : event.currentTarget)}>
              <Icon name="more" />
            </CommandButton>
          )}
        </div>
      </header>}
      {menu && shown && (
        <RowMenu x={menu.getBoundingClientRect().right} y={menu.getBoundingClientRect().bottom + 4} align="end" trigger={menu} label="Thread actions" onClose={(refocus) => { setMenu(undefined); if (refocus) menu.focus(); }}>
          {(item) => <>
            {item({ label: "Rename", run: () => setRenaming(true) })}
            {shown.record.isArchived
              ? item({ label: "Restore", run: () => run({ action: "restore", target: shown.target }) })
              : item({ label: "Archive", run: () => archive(shown.target) })}
          </>}
        </RowMenu>
      )}
      {!remote && (notice || (state && failure)) && (
        <div className="banner error home-thread-notice" role="alert">
          <span>{notice?.message ?? failure}</span>
          {discard && <CommandButton variant="text" onClick={() => archive(discard, true)}>Archive and discard uncommitted changes</CommandButton>}
          {notice && <CommandButton variant="text" onClick={() => setNotice(undefined)}>Dismiss</CommandButton>}
        </div>
      )}
      {remote ? (
        <ThreadUiRoot className="docs-home" theme={theme} host={api} options={composer} isDocumentLink={isDocument}>
          <div className="screen screen-macos screen-sidebar-collapsed">
            <main className="layout layout-sidebar-collapsed">{remotePane}</main>
          </div>
        </ThreadUiRoot>
      ) : closed ? (
        <div className="document-scroll">
          <div className="document empty-document" role="status">
            <h1>Home isn't open</h1>
            <p>{closed}</p>
          </div>
        </div>
      ) : unavailable ? (
        <div className="document-scroll">
          <div className="document empty-document" role="status">
            <h1>This thread isn't available</h1>
            <p>{unavailable}</p>
            {home && <div className="empty-document-actions"><BackToHome presentation="empty" onClick={backHome} /></div>}
          </div>
        </div>
      ) : snapshot && (state?.thread || state?.composing) ? (
        <ThreadUiRoot className="docs-home" theme={theme} host={api} options={composer} isDocumentLink={isDocument}>
          {state.priorities && <Priorities key={state.home?.threadId} host={host} state={state} act={act} select={openThread ?? select} />}
          <LocalThreadPane onCancelWork={onCancelWork} snapshot={snapshot} onSnapshot={() => undefined} onOpenThread={openThread ?? select} appName={appName} drafts={drafts ?? localDrafts} view={view} />
        </ThreadUiRoot>
      ) : null}
    </>
  );
}
